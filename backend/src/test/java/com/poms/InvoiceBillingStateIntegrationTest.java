package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.service.ClockService;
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
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Which POs of a billing month are invoiced, partly invoiced or not yet. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-billing-state-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class InvoiceBillingStateIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-billing")) {
            AppUser a = new AppUser("qa-billing", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-billing").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
    }

    private JsonNode call(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private JsonNode state(JsonNode month, String po) {
        for (JsonNode p : month.get("pos")) if (p.get("poNumber").asText().equals(po)) return p;
        return null;
    }

    @Test
    void reminderOfPosNotInvoicedForTheMonth() throws Exception {
        LocalDate t = clock.today().minusMonths(1);   // last month: fully billable
        int y = t.getYear(), m = t.getMonthValue();
        long projectId = call(post("/api/projects"), Map.of("name", "Billing State Project"), 201).get("id").asLong();
        long[] lines = new long[2];
        String[] numbers = {"PO-BILL-A", "PO-BILL-B"};
        for (int i = 0; i < 2; i++) {
            JsonNode po = call(post("/api/purchase-orders"), Map.of("poNumber", numbers[i], "projectId", projectId, "currency", "EGP",
                    "startDate", t.minusMonths(3).withDayOfMonth(1).toString(), "endDate", t.plusMonths(6).toString(),
                    "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 1))), 201);
            lines[i] = po.get("lineItems").get(0).get("id").asLong();
            call(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Biller " + i, "email", "biller" + i + "@example.test",
                    "phone", "+2012300010" + i, "role", "Dev", "hireDate", t.minusMonths(2).toString(), "lineItemId", lines[i]), 201);
        }

        JsonNode before = call(get("/api/invoices/billing-state").param("year", "" + y).param("month", "" + m), null, 200);
        assertThat(state(before, "PO-BILL-A").get("state").asText()).isEqualTo("NOT_INVOICED");
        assertThat(state(before, "PO-BILL-A").get("billable").decimalValue()).isEqualByComparingTo("30000");
        assertThat(state(before, "PO-BILL-A").get("projectName").asText()).isEqualTo("Billing State Project");
        assertThat(state(before, "PO-BILL-A").get("people").asInt()).isEqualTo(1);

        // invoice PO A only: A is invoiced, B is still to do
        call(post("/api/invoices"), Map.of("year", y, "month", m, "poNumber", "PO-BILL-A"), 201);
        JsonNode after = call(get("/api/invoices/billing-state").param("year", "" + y).param("month", "" + m), null, 200);
        assertThat(state(after, "PO-BILL-A").get("state").asText()).isEqualTo("INVOICED");
        assertThat(state(after, "PO-BILL-B").get("state").asText()).isEqualTo("NOT_INVOICED");
        assertThat(after.get("notInvoiced").asInt()).isEqualTo(before.get("notInvoiced").asInt() - 1);
    }

    private static List<String> kinds(JsonNode preview) {
        List<String> out = new java.util.ArrayList<>();
        preview.get("issues").forEach(i -> out.add(i.get("kind").asText()));
        return out;
    }

    @Test
    void theDraftFlagsALineBillingOverItsMonthlyLimitAndAPoIsInvoicedOnceAMonth() throws Exception {
        LocalDate t = clock.today().minusMonths(1);
        int y = t.getYear(), m = t.getMonthValue();
        long projectId = call(post("/api/projects"), Map.of("name", "Issues Project"), 201).get("id").asLong();
        // a one-month PO with two 30,000 slots
        JsonNode po = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-ISSUE-1", "projectId", projectId, "currency", "EGP",
                "startDate", t.withDayOfMonth(1).toString(), "endDate", t.withDayOfMonth(t.lengthOfMonth()).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();
        JsonNode clean = call(get("/api/invoices/preview").param("year", "" + y).param("month", "" + m).param("poNumber", "PO-ISSUE-1"), null, 200);
        assertThat(clean.get("issues").size()).isZero();

        // two people, then the line is cut to one slot (budget 30,000): they bill 60,000 on it
        for (int i = 0; i < 2; i++)
            call(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Issue Person " + i, "email", "issue" + i + "@example.test",
                    "phone", "+2012300020" + i, "role", "Dev", "hireDate", t.withDayOfMonth(1).toString(), "lineItemId", line,
                    "additionalHeadcount", true), 201);
        call(put("/api/purchase-orders/" + po.get("id").asLong() + "/line-items/" + line), Map.of("lineNumber", "10", "description", "Dev",
                "monthlyRate", 30000, "headcount", 1), 200);
        JsonNode draft = call(get("/api/invoices/preview").param("year", "" + y).param("month", "" + m).param("poNumber", "PO-ISSUE-1"), null, 200);
        assertThat(kinds(draft)).containsExactly("LINE_OVER_LIMIT");   // over its budget, as the PO page shows it
        assertThat(draft.get("issues").get(0).get("message").asText()).contains("over its budget").contains("monthly limit");
        assertThat(draft.get("issues").get(0).get("lineNumber").asText()).isEqualTo("10");
        for (JsonNode i : draft.get("issues")) assertThat(i.get("poNumber").asText()).isEqualTo("PO-ISSUE-1");
        JsonNode month = call(get("/api/invoices/billing-state").param("year", "" + y).param("month", "" + m), null, 200);
        assertThat(state(month, "PO-ISSUE-1").get("issues").asInt()).isEqualTo(1);

        // issuing anyway works once; the PO can be issued again for that month only after its invoice is deleted
        long id = call(post("/api/invoices"), Map.of("year", y, "month", m, "poNumber", "PO-ISSUE-1"), 201).get("summary").get("id").asLong();
        JsonNode gone = call(get("/api/invoices/preview").param("year", "" + y).param("month", "" + m).param("poNumber", "PO-ISSUE-1"), null, 200);
        assertThat(gone.get("lines").size()).isZero();   // left out of the draft once invoiced
        call(post("/api/invoices"), Map.of("year", y, "month", m, "poNumber", "PO-ISSUE-1"), 409);
        call(delete("/api/invoices/" + id), null, 204);
        JsonNode back = call(get("/api/invoices/preview").param("year", "" + y).param("month", "" + m).param("poNumber", "PO-ISSUE-1"), null, 200);
        assertThat(back.get("lines").size()).isEqualTo(2);
        call(post("/api/invoices"), Map.of("year", y, "month", m, "poNumber", "PO-ISSUE-1"), 201);
    }

    @Test
    void theCheckCountsTheWholeBillingMonthNotJustUpToToday() throws Exception {
        LocalDate c = clock.today();   // the current month: most of it is still ahead
        int y = c.getYear(), m = c.getMonthValue();
        long projectId = call(post("/api/projects"), Map.of("name", "Month End Project"), 201).get("id").asLong();
        // a PO for this month only, one 30,000 slot: budget 30,000
        JsonNode po = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-MONTH-END", "projectId", projectId, "currency", "EGP",
                "startDate", c.withDayOfMonth(1).toString(), "endDate", c.withDayOfMonth(c.lengthOfMonth()).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 1))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();
        long pk = call(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Month End Person", "email", "monthend@example.test",
                "phone", "+20123000301", "role", "Dev", "hireDate", c.withDayOfMonth(1).toString(), "lineItemId", line), 201).get("id").asLong();
        JsonNode fits = call(get("/api/invoices/preview").param("year", "" + y).param("month", "" + m).param("poNumber", "PO-MONTH-END"), null, 200);
        assertThat(fits.get("issues").size()).isZero();   // the whole month is exactly the budget

        // a reward on the line this month takes it past its budget once the month is over, even though today it isn't yet
        call(post("/api/employees/" + pk + "/rewards"), Map.of("amount", 1000, "month", String.format("%04d-%02d", y, m), "lineItemId", line), 201);
        JsonNode draft = call(get("/api/invoices/preview").param("year", "" + y).param("month", "" + m).param("poNumber", "PO-MONTH-END"), null, 200);
        assertThat(kinds(draft)).containsExactly("LINE_OVER_LIMIT");
        assertThat(draft.get("issues").get(0).get("message").asText()).contains("by the end of").contains("1,000 over");
    }

    @Test
    void severalIssuedInvoicesDownloadAsOneZipAndDeleteTogether() throws Exception {
        LocalDate t = clock.today().minusMonths(1);
        int y = t.getYear(), m = t.getMonthValue();
        long a = call(post("/api/invoices"), Map.of("year", y, "month", m), 201).get("summary").get("id").asLong();
        long b = call(post("/api/invoices"), Map.of("year", t.minusMonths(1).getYear(), "month", t.minusMonths(1).getMonthValue()), 201).get("summary").get("id").asLong();
        for (String format : List.of("pdf", "sheet", "xlsx", "csv")) {
            var res = mvc.perform(get("/api/invoices/bulk-export").param("ids", a + "," + b).param("format", format))
                    .andExpect(status().isOk()).andReturn().getResponse();
            assertThat(res.getContentType()).isEqualTo("application/zip");
            List<String> names = new java.util.ArrayList<>();
            try (var zip = new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(res.getContentAsByteArray()))) {
                for (var e = zip.getNextEntry(); e != null; e = zip.getNextEntry()) {
                    names.add(e.getName());
                    assertThat(zip.readAllBytes().length).isGreaterThan(0);
                }
            }
            assertThat(names).hasSize(2).doesNotHaveDuplicates();
            assertThat(names).allMatch(n -> n.endsWith(format.equals("pdf") ? ".pdf" : format.equals("csv") ? ".csv" : ".xlsx"));
        }
        // a file in the zip is the same as its single download
        byte[] single = mvc.perform(get("/api/invoices/" + a + "/export").param("format", "csv")).andReturn().getResponse().getContentAsByteArray();
        var zipped = mvc.perform(get("/api/invoices/bulk-export").param("ids", "" + a).param("format", "csv")).andReturn().getResponse().getContentAsByteArray();
        try (var zip = new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(zipped))) {
            zip.getNextEntry();
            assertThat(zip.readAllBytes()).isEqualTo(single);
        }

        JsonNode res = call(delete("/api/invoices").param("ids", a + "," + b + ",999999"), null, 200);
        assertThat(res.size()).isEqualTo(3);
        assertThat(res.get(0).get("deleted").asBoolean()).isTrue();
        assertThat(res.get(1).get("deleted").asBoolean()).isTrue();
        assertThat(res.get(2).get("deleted").asBoolean()).isFalse();
        call(get("/api/invoices/" + a), null, 404);
        call(get("/api/invoices/" + b), null, 404);
    }
}
