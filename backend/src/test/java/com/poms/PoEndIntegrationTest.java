package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.service.ClockService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** People still working after their PO ended: invoiced on it while it has money, or waiting for the next PO. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-po-end;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class PoEndIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    MockMvc mvc;

    static final RequestPostProcessor ADMIN = user("qa-end-admin"), NO_PRICES = user("qa-end-viewer");

    private void ensureUser(String name, Set<Permission> perms) {
        AppUser a = users.findByUsername(name).orElseGet(() -> new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.PMO));
        a.setMustChangePassword(false);
        a.setPermissionSet(perms);
        users.save(a);
    }

    @BeforeEach
    void setUp() {
        ensureUser("qa-end-admin", EnumSet.allOf(Permission.class));
        ensureUser("qa-end-viewer", EnumSet.of(Permission.POSITIONS, Permission.SEE_EMPLOYEES, Permission.SEE_ACTIVE_PO, Permission.INVOICES, Permission.SEE_INVOICES));
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf())).build();
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected, RequestPostProcessor as) throws Exception {
        String s = mvc.perform(req.with(as).contentType(MediaType.APPLICATION_JSON).content(body == null ? "" : json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }
    private JsonNode fetch(String url) throws Exception { return send(get(url), null, 200, ADMIN); }
    private JsonNode draft(YearMonth m, long project) throws Exception {
        return fetch("/api/invoices/preview?year=" + m.getYear() + "&month=" + m.getMonthValue() + "&projectIds=" + project);
    }
    private long project(String name) throws Exception {
        return send(post("/api/projects"), Map.of("name", name, "clientName", "Client"), 201, ADMIN).get("id").asLong();
    }
    /** Hired onto a new position without a PO: [vacancy id, employee id]. */
    private long[] hire(long project, String name, String phone, LocalDate from) throws Exception {
        long vid = send(post("/api/vacancies"), Map.of("projectId", project, "role", "Engineer", "seniority", "Mid"), 201, ADMIN).get("id").asLong();
        long id = send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", name, "email", name.replace(' ', '.').toLowerCase() + "@example.test",
                "phone", phone, "role", "Engineer", "hireDate", from.toString(), "vacancyId", vid), 201, ADMIN).get("id").asLong();
        return new long[]{vid, id};
    }
    /** A PO with one line for heads people: its last day, price a month, and the money on the line. */
    private long line(String poNumber, long project, LocalDate from, LocalDate to, int price, int heads) throws Exception {
        return send(post("/api/purchase-orders"), Map.of("poNumber", poNumber, "projectId", project, "startDate", from.toString(), "endDate", to.toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Eng", "monthlyRate", price, "headcount", heads))), 201, ADMIN).get("lineItems").get(0).get("id").asLong();
    }
    private void budget(long line, String money) { jdbc.update("update po_line_items set allocated_amount = ? where id = ?", new BigDecimal(money), line); }
    private void price(long vacancy, Object value, int expected, RequestPostProcessor as) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("monthlyRate", value);
        send(put("/api/vacancies/" + vacancy + "/temporary-price"), body, expected, as);
    }
    private static void same(JsonNode n, BigDecimal v) { assertThat(n.decimalValue()).isEqualByComparingTo(v); }

    private JsonNode history(long employee) throws Exception { return fetch("/api/history?type=Employee&id=" + employee); }

    private JsonNode listed(long employee) throws Exception {
        for (JsonNode e : fetch("/api/employees")) if (e.get("id").asLong() == employee) return e;
        return null;
    }
    private JsonNode row(long employee) throws Exception {
        for (JsonNode r : fetch("/api/po-end")) if (r.get("employeePk").asLong() == employee) return r;
        return null;
    }
    private Map<String, Object> choice(JsonNode row, String action, Object price) {
        Map<String, Object> m = new HashMap<>();
        m.put("assignmentId", row.get("assignmentId").asLong()); m.put("action", action); m.put("monthlyRate", price);
        return m;
    }
    private JsonNode confirm(int expected, Object... choices) throws Exception { return send(post("/api/po-end"), Map.of("choices", List.of(choices)), expected, ADMIN); }
    /** On a PO that ended with the month before last: [vacancy, employee]. */
    private long[] onEnded(long project, long line, String name, String phone, LocalDate from) throws Exception {
        long[] p = hire(project, name, phone, from);
        send(put("/api/vacancies/" + p[0] + "/po"), Map.of("lineItemId", line), 200, ADMIN);
        return p;
    }
    private static BigDecimal sum(JsonNode rows) { BigDecimal s = BigDecimal.ZERO; for (JsonNode r : rows) s = s.add(r.get("amount").decimalValue()); return s; }

    @Test
    void moneyLeftIsSharedBilledAndTheRestWaits() throws Exception {
        YearMonth now = YearMonth.from(clock.today()), last = now.minusMonths(1), end = now.minusMonths(2);
        LocalDate from = end.atDay(1);
        long project = project("Shared Line"), line = line("PO-END-1", project, from, end.atEndOfMonth(), 30000, 2);
        budget(line, "90000");   // one month for two people was billed: 30,000 left for both, half of the next month
        long[] a = onEnded(project, line, "Shares One", "+201000000701", from), b = onEnded(project, line, "Shares Two", "+201000000702", from);

        // before an answer: not billed, but the amount shows, also when the PO is filtered; never issued
        JsonNode d = draft(last, project);
        assertThat(d.get("lines")).isEmpty();
        assertThat(d.get("waiting")).hasSize(2);
        assertThat(d.get("waiting").get(0).get("poNumber").asText()).isEqualTo("PO-END-1");
        same(d.get("waiting").get(0).get("amount"), new BigDecimal("30000"));
        assertThat(fetch("/api/invoices/preview?year=" + last.getYear() + "&month=" + last.getMonthValue() + "&poNumbers=PO-END-1").get("waiting")).hasSize(2);
        assertThat(fetch("/api/invoices/preview?year=" + last.getYear() + "&month=" + last.getMonthValue() + "&poNumbers=PO-OTHER").get("waiting")).isEmpty();
        send(post("/api/invoices"), Map.of("year", last.getYear(), "month", last.getMonthValue(), "projectIds", List.of(project)), 422, ADMIN);
        send(get("/api/po-end"), null, 403, NO_PRICES);

        // together the money covers half the month; alone, one person has all of it
        JsonNode ra = row(a[1]), rb = row(b[1]);
        same(ra.get("lineLeft"), new BigDecimal("30000"));
        assertThat(ra.get("action").asText()).isEqualTo("CONTINUE");
        LocalDate shared = last.atDay(last.lengthOfMonth() / 2);
        assertThat(ra.get("coveredUntil").asText()).isEqualTo(shared.toString());
        JsonNode alone = send(post("/api/po-end/plan"), Map.of("choices", List.of(choice(ra, "CONTINUE", null), choice(rb, "WAIT", null))), 200, ADMIN);
        for (JsonNode r : alone) if (r.get("employeePk").asLong() == a[1]) assertThat(r.get("coveredUntil").asText()).isEqualTo(last.atEndOfMonth().toString());

        JsonNode res = confirm(200, choice(ra, "CONTINUE", null), choice(rb, "CONTINUE", 35000));
        assertThat(res.get("continued").asInt()).isEqualTo(2);
        assertThat(res.get("waiting").asInt()).isEqualTo(2);
        d = draft(last, project);
        assertThat(d.get("lines")).hasSize(2);
        assertThat(d.get("lines").get(0).get("periodTo").asText()).isEqualTo(shared.toString());
        assertThat(sum(d.get("lines"))).isLessThanOrEqualTo(new BigDecimal("30000.05"));
        assertThat(d.get("issues")).isEmpty();
        assertThat(d.get("waiting")).hasSize(2);
        for (JsonNode w : d.get("waiting")) {
            assertThat(w.get("periodFrom").asText()).isEqualTo(shared.plusDays(1).toString());
            assertThat(w.get("poEnded").isNull()).isTrue();
            same(w.get("monthlyRate"), new BigDecimal(w.get("employeePk").asLong() == a[1] ? "30000" : "35000"));
        }
        assertThat(row(a[1])).isNull();
        JsonNode pa = fetch("/api/employees/" + a[1]);
        assertThat(pa.get("currentAssignment").isNull()).isTrue();
        assertThat(pa.get("poHistory").get(0).get("endReason").asText()).isEqualTo("PO_ENDED");
        assertThat(pa.get("waitingForPo").get("since").asText()).isEqualTo(shared.plusDays(1).toString());
        assertThat(history(a[1]).toString()).contains("PO_END_CONTINUED", "PO_END_WAITING");
        // what the PO shows as used is what the invoices bill
        long poId = pa.get("poHistory").get(0).get("poId").asLong();
        BigDecimal used = fetch("/api/purchase-orders/" + poId + "/consumption").get("consumed").decimalValue();
        assertThat(used.subtract(sum(d.get("lines"))).subtract(new BigDecimal("60000")).abs()).isLessThan(new BigDecimal("0.10"));

        // the new PO: they move on it from the first day it covers
        long next = line("PO-END-1B", project, now.atDay(1), now.plusMonths(11).atEndOfMonth(), 40000, 1);
        send(put("/api/vacancies/" + pa.get("waitingForPo").get("vacancyId").asLong() + "/po"), Map.of("lineItemId", next), 200, ADMIN);
        pa = fetch("/api/employees/" + a[1]);
        assertThat(pa.get("currentAssignment").get("poNumber").asText()).isEqualTo("PO-END-1B");
        assertThat(pa.get("waitingForPo").get("uncoveredUntil").asText()).isEqualTo(last.atEndOfMonth().toString());

        // undo is possible until those days are invoiced
        JsonNode issued = send(post("/api/invoices"), Map.of("year", last.getYear(), "month", last.getMonthValue(), "projectIds", List.of(project)), 201, ADMIN).get("summary");
        // the list tells which project and POs it bills (for its filters)
        for (JsonNode i : fetch("/api/invoices")) if (i.get("id").asLong() == issued.get("id").asLong()) {
            assertThat(i.get("projectId").asLong()).isEqualTo(project);
            assertThat(i.get("pos")).hasSize(1);
            assertThat(i.get("pos").get(0).get("poNumber").asText()).isEqualTo("PO-END-1");
            same(i.get("pos").get(0).get("amount"), i.get("totalAmount").decimalValue());
        }
        send(post("/api/po-end/employees/" + b[1] + "/undo"), null, 204, ADMIN);
        rb = row(b[1]);
        assertThat(rb.get("from").asText()).isEqualTo(shared.plusDays(1).toString());   // the invoiced days stay billed
        assertThat(rb.get("ranOut").asBoolean()).isTrue();
        assertThat(rb.get("coveredUntil").isNull()).isTrue();
        confirm(422, choice(rb, "CONTINUE", null));
    }

    @Test
    void plentyLeftGoesOnThroughTodayAndCanBeUndone() throws Exception {
        YearMonth now = YearMonth.from(clock.today()), end = now.minusMonths(2);
        long project = project("Plenty Left"), line = line("PO-END-2", project, end.atDay(1), end.atEndOfMonth(), 10000, 1);
        budget(line, "60000");
        long[] p = onEnded(project, line, "Goes On", "+201000000711", end.atDay(1));
        JsonNode r = row(p[1]);
        assertThat(listed(p[1]).get("poState").asText()).isEqualTo("ENDED");
        confirm(200, choice(r, "CONTINUE", null));
        assertThat(listed(p[1]).get("poState").asText()).isEqualTo("CONTINUES");
        JsonNode e = fetch("/api/employees/" + p[1]);
        assertThat(e.get("currentAssignment").get("pastEndUntil").asText()).isEqualTo(end.plusMonths(5).atEndOfMonth().toString());
        assertThat(draft(now, project).get("lines")).hasSize(1);
        assertThat(draft(now, project).get("lines").get(0).get("note").asText()).contains("After PO end");
        assertThat(draft(now, project).get("waiting")).isEmpty();
        assertThat(row(p[1])).isNull();
        assertThat(fetch("/api/actions").get("items").toString()).doesNotContain("PO-END-2");
        confirm(409, choice(r, "WAIT", null));
        send(post("/api/po-end/employees/" + p[1] + "/undo"), null, 204, ADMIN);
        assertThat(draft(now, project).get("lines")).isEmpty();
        confirm(200, choice(row(p[1]), "WAIT", null));
        send(post("/api/po-end/employees/" + p[1] + "/undo"), null, 204, ADMIN);
        assertThat(row(p[1])).isNotNull();
    }

    @Test
    void movingStraightToTheNewPoKeepsTheDaysBetween() throws Exception {
        YearMonth now = YearMonth.from(clock.today()), end = now.minusMonths(2);
        long project = project("Straight Move"), line = line("PO-END-3", project, end.atDay(1), end.atEndOfMonth(), 10000, 1);
        // hired long before their first PO: the wait after the PO end is not mistaken for the time before it
        long[] p = onEnded(project, line, "Long Here", "+201000000721", end.minusMonths(6).atDay(1));
        long next = line("PO-END-3B", project, now.atDay(1), now.plusMonths(11).atEndOfMonth(), 20000, 1);
        JsonNode e = send(post("/api/employees/" + p[1] + "/transfer"), Map.of("lineItemId", next, "effectiveDate", now.atDay(1).toString()), 200, ADMIN);
        assertThat(e.get("poHistory").get(0).get("endDate").asText()).isEqualTo(end.atEndOfMonth().toString());
        JsonNode w = draft(now.minusMonths(1), project).get("waiting");
        BigDecimal gap = BigDecimal.ZERO;
        for (JsonNode x : w) if (x.get("periodFrom").asText().equals(now.minusMonths(1).atDay(1).toString())) gap = x.get("amount").decimalValue();
        assertThat(gap).isEqualByComparingTo("10000");
    }

    @Test
    void waitingStartsAfterThePoAlsoForSomeoneHiredLongBefore() throws Exception {
        YearMonth now = YearMonth.from(clock.today()), end = now.minusMonths(2);
        long project = project("No Money"), line = line("PO-END-4", project, end.atDay(1), end.atEndOfMonth(), 10000, 1);
        long[] p = onEnded(project, line, "Old Hand", "+201000000731", end.minusMonths(6).atDay(1));
        JsonNode r = row(p[1]);
        assertThat(r.get("action").asText()).isEqualTo("WAIT");
        confirm(200, choice(r, "WAIT", null));
        JsonNode w = fetch("/api/employees/" + p[1]).get("waitingForPo");
        assertThat(w.get("since").asText()).isEqualTo(end.plusMonths(1).atDay(1).toString());
        assertThat(w.get("uncoveredUntil").isNull()).isTrue();
        same(w.get("monthlyRate"), new BigDecimal("10000"));
    }
}
