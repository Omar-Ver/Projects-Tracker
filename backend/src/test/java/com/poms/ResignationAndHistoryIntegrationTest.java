package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.service.ClockService;
import com.poms.service.EmployeeService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** A resignation date sets the status and contract end; past PO work can be added (and removed) later. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-history-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ResignationAndHistoryIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;
    static int seq = 0;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-history")) {
            AppUser a = new AppUser("qa-history", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-history").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
    }

    private JsonNode call(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private JsonNode hire(String name, long line, LocalDate hired, LocalDate resigned) throws Exception {
        int n = ++seq;
        Map<String, Object> b = new HashMap<>(Map.of("autoGenerateId", true, "fullName", name, "email", "hist" + n + "@example.test",
                "phone", "+20122000" + (100 + n), "role", "Dev", "hireDate", hired.toString(), "lineItemId", line, "additionalHeadcount", true));
        if (resigned != null) b.put("extra", Map.of("resignedOn", resigned.toString()));
        return call(post("/api/employees"), b, 201);
    }

    private static Map<String, Object> edit(JsonNode d, Map<String, Object> extra) {
        Map<String, Object> b = new HashMap<>();
        b.put("fullName", d.get("fullName").asText()); b.put("role", d.get("role").asText()); b.put("hireDate", d.get("hireDate").asText());
        b.put("email", d.get("email").asText()); b.put("phone", d.get("phone").asText());
        b.put("extra", extra);
        return b;
    }

    @Test
    void resignationDateAndPastPoWork() throws Exception {
        LocalDate t = clock.today();
        long projectId = call(get("/api/projects"), null, 200).get(0).get("id").asLong();
        JsonNode po = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-HIST-1", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(8).toString(), "endDate", t.plusMonths(4).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 4),
                        Map.of("lineNumber", "20", "description", "QA", "monthlyRate", 20000, "headcount", 2))), 201);
        long line10 = po.get("lineItems").get(0).get("id").asLong(), line20 = po.get("lineItems").get(1).get("id").asLong();

        // editing in a resignation date that has passed: Resigned, contract ends that day, allocation closed
        JsonNode a = hire("Ali Edited", line10, t.minusMonths(3), null);
        long aId = a.get("id").asLong();
        JsonNode aEd = call(put("/api/employees/" + aId), edit(a, Map.of("resignedOn", t.minusDays(5).toString())), 200);
        assertThat(aEd.get("status").asText()).isEqualTo("RESIGNED");
        assertThat(aEd.get("lastWorkingDay").asText()).isEqualTo(t.minusDays(5).toString());
        assertThat(aEd.get("contractEndDate").asText()).isEqualTo(t.minusDays(5).toString());
        assertThat(aEd.get("currentAssignment").isNull()).isTrue();

        // entered with a future resignation date: Resigning until then, contract ends that day, no replacement opened
        JsonNode b = hire("Basma Leaving", line10, t.minusMonths(1), t.plusDays(20));
        assertThat(b.get("status").asText()).isEqualTo("RESIGNING");
        assertThat(b.get("contractEndDate").asText()).isEqualTo(t.plusDays(20).toString());
        assertThat(b.get("replacementRequested").asBoolean()).isFalse();

        // the Resignation panel also moves the contract end, and removing the date restores the yearly term
        JsonNode c = hire("Cairo Staying", line20, t.minusMonths(2), null);
        long cId = c.get("id").asLong();
        String yearly = c.get("contractEndDate").asText();
        JsonNode set = call(put("/api/employees/" + cId + "/last-working-day"), Map.of("lastWorkingDay", t.plusDays(30).toString(), "requireReplacement", false), 200);
        assertThat(set.get("employee").get("contractEndDate").asText()).isEqualTo(t.plusDays(30).toString());
        Map<String, Object> clear = new HashMap<>(); clear.put("lastWorkingDay", null); clear.put("requireReplacement", null);
        assertThat(call(put("/api/employees/" + cId + "/last-working-day"), clear, 200).get("employee").get("contractEndDate").asText()).isEqualTo(yearly);

        // past PO work for Ali on line 20, before he joined line 10
        LocalDate from = t.minusMonths(7), to = t.minusMonths(3).minusDays(1);
        call(post("/api/employees/" + aId + "/past-assignments"), Map.of("lineItemId", line20, "startDate", from.toString(), "endDate", t.plusDays(3).toString()), 422);   // not past
        call(post("/api/employees/" + aId + "/past-assignments"), Map.of("lineItemId", line20, "startDate", t.minusMonths(10).toString(), "endDate", to.toString()), 422);  // before the PO's lead-in month
        JsonNode withPast = call(post("/api/employees/" + aId + "/past-assignments"), Map.of("lineItemId", line20, "startDate", from.toString(), "endDate", to.toString()), 200);
        JsonNode added = null;
        for (JsonNode h : withPast.get("poHistory")) if (EmployeeService.ADDED_LATER.equals(h.get("endReason").asText())) added = h;
        assertThat(added).isNotNull();
        assertThat(added.get("lineNumber").asText()).isEqualTo("20");
        assertThat(added.get("monthlyRate").decimalValue()).isEqualByComparingTo("20000");
        assertThat(withPast.get("hireDate").asText()).isEqualTo(from.toString());   // worked here earlier than the recorded hire date
        // the line shows him as a past user
        assertThat(call(get("/api/dashboard"), null, 200).toString()).contains("Ali Edited");
        // and it can be removed again (added by mistake)
        JsonNode removed = call(delete("/api/employees/" + aId + "/past-assignments/" + added.get("id").asLong()), null, 200);
        assertThat(removed.get("poHistory").toString()).doesNotContain(EmployeeService.ADDED_LATER);

        // one PO line at a time: history crossing his own line-10 time is refused; another person on the same line and dates is fine
        call(post("/api/employees/" + aId + "/past-assignments"), Map.of("lineItemId", line20, "startDate", from.toString(), "endDate", t.minusMonths(2).toString()), 422);
        JsonNode other = call(post("/api/employees/" + cId + "/past-assignments"), Map.of("lineItemId", line20, "startDate", from.toString(), "endDate", to.toString()), 200);
        assertThat(other.get("poHistory").toString()).contains(EmployeeService.ADDED_LATER);

        // a wrong entry can be fixed: shorter period and another rate; it still may not overlap his line-10 time
        JsonNode again = call(post("/api/employees/" + aId + "/past-assignments"), Map.of("lineItemId", line20, "startDate", from.toString(), "endDate", to.toString()), 200);
        long pastId = -1, line10Entry = -1;
        for (JsonNode h : again.get("poHistory")) {
            if (EmployeeService.ADDED_LATER.equals(h.get("endReason").asText())) pastId = h.get("id").asLong();
            else if ("10".equals(h.get("lineNumber").asText())) line10Entry = h.get("id").asLong();
        }
        JsonNode fixed = call(put("/api/employees/" + aId + "/assignments/" + pastId), Map.of("endDate", to.minusDays(10).toString(), "monthlyRate", 18000), 200);
        JsonNode fixedRow = null;
        for (JsonNode h : fixed.get("poHistory")) if (h.get("id").asLong() == pastId) fixedRow = h;
        assertThat(fixedRow.get("endDate").asText()).isEqualTo(to.minusDays(10).toString());
        assertThat(fixedRow.get("monthlyRate").decimalValue()).isEqualByComparingTo("18000");
        call(put("/api/employees/" + aId + "/assignments/" + pastId), Map.of("endDate", t.minusMonths(2).toString()), 422);   // would overlap line 10

        // any ended entry can be removed, whatever the reason (his line-10 time ended when he resigned) ...
        assertThat(line10Entry).isPositive();
        JsonNode noLine10 = call(delete("/api/employees/" + aId + "/past-assignments/" + line10Entry), null, 200);
        assertThat(noLine10.get("poHistory").toString()).doesNotContain("\"lineNumber\":\"10\"");
        // ... but not someone's current line: that is ended by re-allocating them or a last working day
        long cCurrent = call(get("/api/employees/" + cId), null, 200).get("currentAssignment").get("id").asLong();
        call(delete("/api/employees/" + cId + "/past-assignments/" + cCurrent), null, 422);
    }

    @Test
    void workAddedAfterThePoEndedIsBilledWhileTheLineHasBudget() throws Exception {
        LocalDate t = clock.today();
        long projectId = call(get("/api/projects"), null, 200).get(0).get("id").asLong();
        // a PO that ran six months and ended four months ago: line 10 at 10,000 a month, budget 60,000
        LocalDate start = t.minusMonths(9).withDayOfMonth(1), end = t.minusMonths(4).withDayOfMonth(1).plusMonths(1).minusDays(1);
        JsonNode ended = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-AFTER-END", "projectId", projectId, "currency", "EGP",
                "startDate", start.toString(), "endDate", end.toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 10000, "headcount", 1, "allocatedAmount", 60000))), 201);
        long line = ended.get("lineItems").get(0).get("id").asLong();
        hireExpect("Early Leaver", line, start, start.plusMonths(5).minusDays(1), 201);   // five months: 50,000 used

        // someone now on another PO worked on it for a month after it ended
        JsonNode other = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-AFTER-OTHER", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(12).toString(), "endDate", t.plusMonths(12).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 5000, "headcount", 2))), 201);
        long p2 = hire("Came Back", other.get("lineItems").get(0).get("id").asLong(), t.minusMonths(1), null).get("id").asLong();
        LocalDate after = end.plusDays(1), afterEnd = after.plusMonths(1).minusDays(1);
        call(post("/api/employees/" + p2 + "/past-assignments"), Map.of("lineItemId", line, "startDate", after.toString(), "endDate", afterEnd.toString()), 200);

        // billed on the invoice for that month, marked as after the PO end
        JsonNode preview = call(get("/api/invoices/preview").param("year", "" + after.getYear()).param("month", "" + after.getMonthValue())
                .param("poNumber", "PO-AFTER-END"), null, 200);
        JsonNode row = null;
        for (JsonNode l : preview.get("lines")) if ("PO-AFTER-END".equals(l.get("poNumber").asText())) row = l;
        assertThat(row).isNotNull();
        assertThat(row.get("amount").decimalValue()).isEqualByComparingTo("10000");
        assertThat(row.toString()).contains("After PO end");

        // a second month would take the line to 70,000 of its 60,000 budget: refused
        LocalDate next = afterEnd.plusDays(1);
        JsonNode refused = call(post("/api/employees/" + p2 + "/past-assignments"), Map.of("lineItemId", line, "startDate", next.toString(),
                "endDate", next.plusMonths(1).minusDays(1).toString()), 422);
        assertThat(refused.toString()).contains("budget");
    }

    @Test
    void someoneWhoAlreadyLeftCanBeEnteredOnAFullLineOfAClosedPo() throws Exception {
        LocalDate t = clock.today();
        long projectId = call(get("/api/projects"), null, 200).get(0).get("id").asLong();
        JsonNode po = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-HIST-OLD", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(14).toString(), "endDate", t.minusMonths(2).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 1))), 201);
        long poId = po.get("id").asLong(), line = po.get("lineItems").get(0).get("id").asLong();
        hire("Fills The Slot", line, t.minusMonths(13), null);                               // the only slot is taken
        call(patch("/api/purchase-orders/" + poId + "/status"), Map.of("status", "CLOSED"), 200);
        hireExpect("New Hire Refused", line, t.minusMonths(12), null, 422);                  // a normal hire is still refused
        JsonNode left = hireExpect("Gone Already", line, t.minusMonths(12), t.minusMonths(6), 201);
        assertThat(left.get("status").asText()).isEqualTo("RESIGNED");
        assertThat(left.get("currentAssignment").isNull()).isTrue();
        assertThat(left.get("poHistory").get(0).get("poNumber").asText()).isEqualTo("PO-HIST-OLD");
        assertThat(left.get("poHistory").get(0).get("endDate").asText()).isEqualTo(t.minusMonths(6).toString());
    }

    @Test
    void poConsumptionMonthByMonth() throws Exception {
        LocalDate t = clock.today();
        long projectId = call(get("/api/projects"), null, 200).get(0).get("id").asLong();
        JsonNode po = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-CONSUME", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(3).withDayOfMonth(1).toString(), "endDate", t.plusMonths(2).withDayOfMonth(1).minusDays(1).plusMonths(1).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2))), 201);
        long poId = po.get("id").asLong(), line = po.get("lineItems").get(0).get("id").asLong();
        hire("Constant Worker", line, t.minusMonths(3).withDayOfMonth(1), null);
        JsonNode c = call(get("/api/purchase-orders/" + poId + "/consumption"), null, 200);
        assertThat(c.get("months").size()).isEqualTo(c.get("monthsTotal").asInt());
        // the first full month is a whole month's rate
        assertThat(c.get("months").get(0).get("consumed").decimalValue()).isEqualByComparingTo("30000");
        assertThat(c.get("months").get(0).get("headcount").asInt()).isEqualTo(1);
        // consumed + planned = what the person costs over the whole PO; the last month is all plan
        JsonNode lastMonth = c.get("months").get(c.get("months").size() - 1);
        assertThat(lastMonth.get("consumed").decimalValue()).isEqualByComparingTo("0");
        assertThat(lastMonth.get("planned").decimalValue()).isEqualByComparingTo("30000");
        assertThat(c.get("projectedTotal").decimalValue()).isEqualByComparingTo(c.get("consumed").decimalValue().add(c.get("planned").decimalValue()));
        assertThat(c.get("monthlyRunRate").decimalValue()).isEqualByComparingTo("30000");
        assertThat(c.get("lines").get(0).get("people").asInt()).isEqualTo(1);
        // the line month by month: one entry per PO month, the same figures as the PO's months, adding up to the line's totals
        JsonNode lineMonths = c.get("lines").get(0).get("months");
        assertThat(lineMonths.size()).isEqualTo(c.get("months").size());
        java.math.BigDecimal lineUsed = java.math.BigDecimal.ZERO, linePlanned = java.math.BigDecimal.ZERO;
        for (int i = 0; i < lineMonths.size(); i++) {
            assertThat(lineMonths.get(i).get("month").asText()).isEqualTo(c.get("months").get(i).get("month").asText());
            assertThat(lineMonths.get(i).get("consumed").decimalValue()).isEqualByComparingTo(c.get("months").get(i).get("consumed").decimalValue());
            lineUsed = lineUsed.add(lineMonths.get(i).get("consumed").decimalValue());
            linePlanned = linePlanned.add(lineMonths.get(i).get("planned").decimalValue());
        }
        assertThat(lineUsed).isEqualByComparingTo(c.get("lines").get(0).get("consumed").decimalValue());
        assertThat(linePlanned).isEqualByComparingTo(c.get("lines").get(0).get("planned").decimalValue());
        assertThat(c.get("people").get(0).get("name").asText()).isEqualTo("Constant Worker");
        // the person month by month: days on the PO, the monthly rate and the amounts, adding up to their totals
        JsonNode person = c.get("people").get(0), pMonths = person.get("months");
        assertThat(pMonths.size()).isEqualTo(c.get("months").size());
        assertThat(pMonths.get(0).get("daysConsumed").asInt()).isEqualTo(pMonths.get(0).get("daysInMonth").asInt());
        assertThat(pMonths.get(0).get("rate").decimalValue()).isEqualByComparingTo("30000");
        java.math.BigDecimal pUsed = java.math.BigDecimal.ZERO, pPlanned = java.math.BigDecimal.ZERO;
        for (JsonNode pm : pMonths) {
            pUsed = pUsed.add(pm.get("consumed").decimalValue());
            pPlanned = pPlanned.add(pm.get("planned").decimalValue());
            assertThat(pm.get("daysConsumed").asInt() + pm.get("daysPlanned").asInt()).isLessThanOrEqualTo(pm.get("daysInMonth").asInt());
        }
        assertThat(pUsed).isEqualByComparingTo(person.get("consumed").decimalValue());
        assertThat(pPlanned).isEqualByComparingTo(person.get("planned").decimalValue());
        assertThat(c.get("verdict").asText()).isNotBlank();
    }

    private JsonNode hireExpect(String name, long line, LocalDate hired, LocalDate resigned, int expected) throws Exception {
        int n = ++seq;
        Map<String, Object> b = new HashMap<>(Map.of("autoGenerateId", true, "fullName", name, "email", "hist" + n + "@example.test",
                "phone", "+20122000" + (100 + n), "role", "Dev", "hireDate", hired.toString(), "lineItemId", line, "additionalHeadcount", true));
        if (resigned != null) b.put("extra", Map.of("resignedOn", resigned.toString()));
        return call(post("/api/employees"), b, expected);
    }
}
