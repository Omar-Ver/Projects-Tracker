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

/** People with no PO yet, or whose PO ended, count in the Dashboard and the reports once, apart from what is invoiced. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-no-running-po;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class NoRunningPoCountedIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        AppUser a = users.findByUsername("qa-no-po").orElseGet(() -> new AppUser("qa-no-po", "QA", encoder.encode("qa-pass-123"), UserRole.PMO));
        a.setMustChangePassword(false);
        a.setPermissionSet(EnumSet.allOf(Permission.class));
        users.save(a);
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf()).with(user("qa-no-po"))).build();
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        String s = mvc.perform(req.contentType(MediaType.APPLICATION_JSON).content(body == null ? "" : json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }
    private JsonNode fetch(String url) throws Exception { return send(get(url), null, 200); }
    private long project(String name) throws Exception { return send(post("/api/projects"), Map.of("name", name, "clientName", "No Po Client"), 201).get("id").asLong(); }
    private long[] hire(long project, String name, String phone, LocalDate from) throws Exception {
        long vid = send(post("/api/vacancies"), Map.of("projectId", project, "role", "Engineer", "seniority", "Mid"), 201).get("id").asLong();
        long id = send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", name, "email", name.replace(' ', '.').toLowerCase() + "@example.test",
                "phone", phone, "role", "Engineer", "hireDate", from.toString(), "vacancyId", vid), 201).get("id").asLong();
        return new long[]{vid, id};
    }
    private long line(String po, long project, LocalDate from, LocalDate to, int price) throws Exception {
        return send(post("/api/purchase-orders"), Map.of("poNumber", po, "projectId", project, "startDate", from.toString(), "endDate", to.toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Eng", "monthlyRate", price, "headcount", 1))), 201).get("lineItems").get(0).get("id").asLong();
    }
    private void on(long[] person, long line) throws Exception { send(put("/api/vacancies/" + person[0] + "/po"), Map.of("lineItemId", line), 200); }
    private void price(long[] person, int price) throws Exception { send(put("/api/vacancies/" + person[0] + "/temporary-price"), Map.of("monthlyRate", price), 204); }

    private static BigDecimal of(JsonNode byCurrency) { BigDecimal s = BigDecimal.ZERO; for (JsonNode v : byCurrency) s = s.add(v.decimalValue()); return s; }
    private static BigDecimal sum(JsonNode rows, String key) {
        BigDecimal s = BigDecimal.ZERO;
        for (JsonNode r : rows) if (r.hasNonNull(key)) s = s.add(r.get(key).decimalValue());
        return s;
    }
    private static void same(BigDecimal a, String b) { assertThat(a).isEqualByComparingTo(b); }
    private JsonNode report(Object... kv) throws Exception {
        Map<String, Object> m = new HashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return send(post("/api/reports/run"), m, 200);
    }

    @Test
    void theyCountOnceEverywhereAndApartFromWhatIsInvoiced() throws Exception {
        YearMonth now = YearMonth.from(clock.today()), last = now.minusMonths(1);
        LocalDate from = now.minusMonths(3).atDay(1), today = clock.today();
        long mixed = project("Mixed Project"), bare = project("Bare Project");
        long[] running = hire(mixed, "On Running", "+201000000601", from), ended = hire(mixed, "On Ended", "+201000000602", from);
        on(running, line("PO-RUN-1", mixed, from, today.plusMonths(6), 10000));
        on(ended, line("PO-OVER-1", mixed, from, now.minusMonths(2).atEndOfMonth(), 20000));
        long[] held = hire(mixed, "No Po Yet", "+201000000603", last.atDay(1)), alone = hire(bare, "Only One", "+201000000604", last.atDay(1)), free = hire(bare, "No Price", "+201000000605", last.atDay(1));
        price(held, 4000);
        price(alone, 3000);

        // ---- the month: the invoice draft plus what the invoice page lists as waiting
        for (String filter : List.of("", "&project=Mixed Project", "&project=Bare Project")) {
            JsonNode m = fetch("/api/dashboard/money?year=" + last.getYear() + filter).get("months").get(last.getMonthValue() - 1);
            String projects = filter.contains("Mixed") ? "&projectIds=" + mixed : filter.contains("Bare") ? "&projectIds=" + bare : "";
            JsonNode draft = fetch("/api/invoices/preview?year=" + last.getYear() + "&month=" + last.getMonthValue() + projects);
            assertThat(of(m.get("waiting"))).isEqualByComparingTo(sum(draft.get("waiting"), "amount"));
            assertThat(of(m.get("revenue")).subtract(of(m.get("waiting")))).isEqualByComparingTo(sum(draft.get("lines"), "amount"));
        }
        JsonNode year = fetch("/api/dashboard/money?year=" + last.getYear()).get("months").get(last.getMonthValue() - 1);
        same(of(year.get("waiting")), "27000");      // 20,000 on the ended PO, 4,000 and 3,000 temporary
        assertThat(year.get("waitingPeople").asInt()).isEqualTo(3);
        // a PO filter: only the person still on that PO
        same(of(fetch("/api/dashboard/money?year=" + last.getYear() + "&poNumber=PO-OVER-1").get("months").get(last.getMonthValue() - 1).get("waiting")), "20000");
        Map<String, String> marks = new HashMap<>();
        for (JsonNode p : fetch("/api/dashboard/net-revenue?month=" + last).get("people")) assertThat(marks.put(p.get("name").asText(), p.path("noPo").asText(null))).isNull();
        assertThat(marks).containsEntry("On Running", null).containsEntry("On Ended", "PO_ENDED").containsEntry("No Po Yet", "WAITING").containsEntry("Only One", "WAITING");

        // ---- the team: those on a line in the metrics, the others beside them
        JsonNode d = fetch("/api/dashboard?client=No Po Client"), w = d.get("totals").get("waiting");
        assertThat(d.get("totals").get("metrics").get("activeEmployees").asInt()).isEqualTo(2);
        assertThat(w.get("active").asInt()).isEqualTo(3);
        assertThat(w.get("poEnded").asInt()).isEqualTo(1);
        assertThat(w.get("withoutPrice").asInt()).isEqualTo(1);
        Map<String, Integer> byProject = new HashMap<>();
        for (JsonNode p : d.get("projects")) byProject.put(p.get("projectName").asText(), p.get("waitingForPo").asInt());
        assertThat(byProject).containsEntry("Mixed Project", 1).containsEntry("Bare Project", 2);   // no PO at all, still a row
        mvc.perform(get("/api/dashboard/report.pdf?month=" + last)).andExpect(status().isOk());

        long client = 0;
        for (JsonNode p : fetch("/api/projects")) if (p.get("id").asLong() == bare) client = p.get("clientId").asLong();
        // ---- workforce: everyone once, also within a project
        for (String by : List.of("month", "project", "po")) {
            JsonNode r = report("dataset", "workforce", "groupBy", by, "clientId", client, "from", now.atDay(1).toString(), "to", today.toString());
            same(sum(r.get("rows"), "headcount"), "5"); same(sum(r.get("rows"), "noPo"), "4");
            same(sum(r.get("rows"), "billing"), "37000"); same(sum(r.get("rows"), "noPoBilling"), "27000");
        }
        JsonNode one = report("dataset", "workforce", "groupBy", "project", "from", now.atDay(1).toString(), "to", today.toString(), "projectId", bare);
        same(sum(one.get("rows"), "headcount"), "2"); same(sum(one.get("rows"), "billing"), "3000");

        // ---- employee list
        Map<String, JsonNode> list = new HashMap<>();
        for (JsonNode r : report("dataset", "employees", "clientId", client).get("rows")) list.put(r.get("fullName").asText(), r);
        assertThat(list.get("No Po Yet").get("poState").asText()).isEqualTo("No PO yet");
        assertThat(list.get("No Po Yet").get("project").asText()).isEqualTo("Mixed Project");
        same(list.get("No Po Yet").get("unitPrice").decimalValue(), "4000");
        assertThat(list.get("On Ended").get("poState").asText()).isEqualTo("PO ended");
        assertThat(list.get("On Running").get("poState").isNull()).isTrue();

        // ---- the custom report: every level, both layouts
        for (String level : List.of("project", "po", "line", "person")) for (String layout : List.of("outline", "table")) {
            JsonNode r = report("dataset", "projects", "groupBy", level, "layout", layout, "clientId", client, "columns", List.of("working", "noPo", "runRate", "fillPct", "pos", "personStatus"));
            assertThat(r.get("totals").get("working").asInt()).as(level + layout).isEqualTo(5);
            assertThat(r.get("totals").get("noPo").asInt()).as(level + layout).isEqualTo(4);
            same(r.get("totals").get("runRate").decimalValue(), "37000");
            if (r.get("totals").has("fillPct")) same(r.get("totals").get("fillPct").decimalValue(), "100");   // two slots, two on them
            if (r.get("totals").has("pos")) assertThat(r.get("totals").get("pos").asInt()).isEqualTo(2);
            assertThat(r.toString()).contains("Bare Project");
            if ("person".equals(level)) assertThat(r.toString()).contains("Working · no PO yet", "Working · PO ended", "No PO yet");
            for (String format : List.of("xlsx", "pdf"))
                mvc.perform(post("/api/reports/export").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(
                        Map.of("dataset", "projects", "groupBy", level, "layout", layout, "format", format)))).andExpect(status().isOk());
        }
        // a question about POs leaves them out
        assertThat(report("dataset", "projects", "groupBy", "person", "status", "ACTIVE").toString()).doesNotContain("No PO yet");

        // ---- once on a PO they are ordinary again
        on(held, line("PO-NEW-1", mixed, last.atDay(1), today.plusMonths(6), 9000));
        same(of(fetch("/api/dashboard/money?year=" + last.getYear()).get("months").get(last.getMonthValue() - 1).get("waiting")), "23000");
        assertThat(fetch("/api/dashboard?client=No Po Client").get("totals").get("waiting").get("active").asInt()).isEqualTo(2);
        assertThat(free[1]).isPositive();
    }
}
