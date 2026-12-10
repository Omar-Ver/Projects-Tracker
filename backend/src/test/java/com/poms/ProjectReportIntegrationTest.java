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
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The custom projects / POs / lines / people report (outline and table, Excel and PDF) and closed POs on the dashboard. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-project-report-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ProjectReportIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-projreport")) {
            AppUser a = new AppUser("qa-projreport", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-projreport").authorities(new SimpleGrantedAuthority("PERM_NONE")))).build();
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private static Map<String, Object> line(String no, String desc, Object rate, Object hc) {
        Map<String, Object> m = new HashMap<>();
        m.put("lineNumber", no); m.put("description", desc); m.put("monthlyRate", rate); m.put("headcount", hc);
        return m;
    }

    /** An outline project row and the rows under it. */
    private static List<JsonNode> projectBlock(JsonNode rows, String project) {
        List<JsonNode> out = new java.util.ArrayList<>();
        boolean in = false;
        for (JsonNode row : rows) {
            if (row.get("_level").asInt() == 0) in = project.equals(row.get("item").asText());
            if (in) out.add(row);
        }
        return out;
    }

    private void hire(String name, String email, String phone, LocalDate hireDate, long lineId) throws Exception {
        send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", name, "email", email, "phone", phone, "role", "Dev",
                "hireDate", hireDate.toString(), "lineItemId", lineId, "additionalHeadcount", true), 201);
    }

    @Test
    void reportsProjectsPosLinesAndPeople() throws Exception {
        LocalDate t = clock.today();
        long projectId = send(post("/api/projects"), Map.of("name", "Report Project", "clientName", "ACME"), 201).get("id").asLong();
        LocalDate start = t.minusMonths(3).withDayOfMonth(1), end = t.plusMonths(9);
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-RPT-1", "projectId", projectId, "currency", "EGP",
                "startDate", start.toString(), "endDate", end.toString(),
                "lineItems", List.of(line("10", "Java", 1000, 3), line("20", "QA", 500, 1))), 201);
        long l10 = 0, l20 = 0;
        for (JsonNode li : po.get("lineItems")) if ("10".equals(li.get("lineNumber").asText())) l10 = li.get("id").asLong(); else l20 = li.get("id").asLong();
        hire("Ali Working", "ali.rpt@example.test", "+201000000401", t.minusMonths(2), l10);
        hire("Bea Waiting", "bea.rpt@example.test", "+201000000402", t.plusDays(10), l10);
        hire("Cai Working", "cai.rpt@example.test", "+201000000403", t.minusMonths(1), l20);

        // ---- organized outline down to lines: project > PO > line 10, line 20
        Map<String, Object> req = new HashMap<>(Map.of("dataset", "projects", "groupBy", "line", "layout", "outline", "projectId", projectId,
                "columns", List.of("startDate", "endDate", "months", "headcount", "assigned", "working", "waiting", "openVacancies", "freeSlots", "names")));
        JsonNode r = send(post("/api/reports/run"), req, 200);
        assertThat(r.get("layout").asText()).isEqualTo("outline");
        assertThat(r.get("columns").get(0).get("key").asText()).isEqualTo("item");
        JsonNode rows = r.get("rows");
        assertThat(rows).hasSize(4);
        JsonNode project = rows.get(0), poRow = rows.get(1), line10 = rows.get(2), line20 = rows.get(3);
        assertThat(project.get("_level").asInt()).isZero();
        assertThat(project.get("item").asText()).isEqualTo("Report Project");
        assertThat(project.get("startDate").asText()).isEqualTo(start.toString());
        assertThat(project.get("endDate").asText()).isEqualTo(end.toString());
        assertThat(project.get("headcount").decimalValue()).isEqualByComparingTo("4");
        assertThat(project.get("assigned").asInt()).isEqualTo(3);
        assertThat(project.get("working").asInt()).isEqualTo(2);
        assertThat(project.get("waiting").asInt()).isEqualTo(1);
        assertThat(project.get("freeSlots").asInt()).isEqualTo(1);
        assertThat(poRow.get("item").asText()).isEqualTo("PO PO-RPT-1");
        assertThat(line10.get("_level").asInt()).isEqualTo(2);
        assertThat(line10.get("working").asInt()).isEqualTo(1);
        assertThat(line10.get("waiting").asInt()).isEqualTo(1);
        assertThat(line10.get("freeSlots").asInt()).isEqualTo(1);
        assertThat(line10.get("names").asText()).contains("Ali Working").contains("Bea Waiting (waiting)");
        assertThat(line20.get("assigned").asInt()).isEqualTo(1);
        assertThat(r.get("totals").get("working").asInt()).isEqualTo(2);       // the project's, not project + PO + lines
        assertThat(r.get("highlights").toString()).contains("Candidates assigned");

        // ---- a flat table of the people, with the PO's dates repeated on each row
        req.putAll(Map.of("groupBy", "person", "layout", "table", "columns", List.of("project", "poNumber", "startDate", "lineNumber", "employeeName", "personStatus", "working")));
        JsonNode people = send(post("/api/reports/run"), req, 200);
        Map<String, String> statusByName = new HashMap<>();
        people.get("rows").forEach(p -> {
            statusByName.put(p.get("employeeName").asText(), p.get("personStatus").asText());
            assertThat(p.get("poNumber").asText()).isEqualTo("PO-RPT-1");
            assertThat(p.get("startDate").asText()).isEqualTo(start.toString());
        });
        assertThat(statusByName).containsEntry("Ali Working", "Working").containsEntry("Bea Waiting", "Waiting to join").containsEntry("Cai Working", "Working");
        assertThat(people.get("totals").get("working").asInt()).isEqualTo(2);

        // ---- the same as Excel and as PDF
        byte[] xlsx = mvc.perform(post("/api/reports/export").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(req)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        assertThat(new String(xlsx, 0, 2)).isEqualTo("PK");
        req.put("layout", "outline");
        byte[] pdf = mvc.perform(post("/api/reports/export?format=pdf").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(req)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        assertThat(new String(pdf, 0, 5)).isEqualTo("%PDF-");
        byte[] otherPdf = mvc.perform(post("/api/reports/export?format=pdf").contentType(MediaType.APPLICATION_JSON).content("{\"dataset\":\"workforce\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        assertThat(new String(otherPdf, 0, 5)).isEqualTo("%PDF-");
        send(post("/api/reports/run"), Map.of("dataset", "projects", "groupBy", "team"), 422);
    }

    @Test
    void reportsSayRepeatedDetailsOnceSortAndKeepTheColumnOrder() throws Exception {
        LocalDate t = clock.today();
        long projectId = send(post("/api/projects"), Map.of("name", "Arrange Project"), 201).get("id").asLong();
        for (String[] p : new String[][]{{"PO-ARR-1", "2"}, {"PO-ARR-2", "6"}, {"PO-ARR-3", "4"}}) {
            Map<String, Object> body = new HashMap<>(Map.of("poNumber", p[0], "projectId", projectId, "currency", "EGP",
                    "startDate", t.minusMonths(1).toString(), "endDate", t.plusMonths(Integer.parseInt(p[1])).toString(),
                    "lineItems", List.of(line("1", "Dev", 1000, 1))));
            body.put("spocName", "Nour Spoc");
            send(post("/api/purchase-orders"), body, 201);
        }
        // a second project with another SPOC, so the SPOC is not the same on every row of the report
        long other = send(post("/api/projects"), Map.of("name", "Arrange Other Project"), 201).get("id").asLong();
        Map<String, Object> otherPo = new HashMap<>(Map.of("poNumber", "PO-ARR-9", "projectId", other, "currency", "EGP",
                "startDate", t.minusMonths(1).toString(), "endDate", t.plusMonths(3).toString(), "lineItems", List.of(line("1", "Dev", 1000, 1))));
        otherPo.put("spocName", "Omar Other");
        send(post("/api/purchase-orders"), otherPo, 201);
        Map<String, Object> req = new HashMap<>(Map.of("dataset", "projects", "groupBy", "po", "layout", "outline",
                "status", "ACTIVE", "columns", List.of("endDate", "poStatus", "spoc", "startDate", "headcount")));

        // only active POs: their status is said once, under the title, not on every row
        JsonNode r = send(post("/api/reports/run"), req, 200);
        List<String> keys = new java.util.ArrayList<>();
        r.get("columns").forEach(c -> keys.add(c.get("key").asText()));
        assertThat(keys).doesNotContain("poStatus");
        assertThat(r.get("subtitle").asText()).contains("PO status: Active");
        // one SPOC for all the project's POs: named on the project row only
        List<JsonNode> block = projectBlock(r.get("rows"), "Arrange Project");
        assertThat(block).hasSize(4);
        assertThat(block.get(0).get("spoc").asText()).isEqualTo("Nour Spoc");
        for (int i = 1; i < block.size(); i++) assertThat(block.get(i).get("spoc").isNull()).isTrue();
        // the columns in the order asked for, after the name column
        assertThat(keys).containsSubsequence("item", "endDate", "spoc", "startDate", "headcount");

        // sorted: the POs by end date, latest first, still under their project
        req.put("sortBy", "endDate"); req.put("sortDir", "desc");
        block = projectBlock(send(post("/api/reports/run"), req, 200).get("rows"), "Arrange Project");
        assertThat(List.of(block.get(1).get("item").asText(), block.get(2).get("item").asText(), block.get(3).get("item").asText()))
                .containsExactly("PO PO-ARR-2", "PO PO-ARR-3", "PO PO-ARR-1");
        // sorted by a column that then left the report (unticked): the report still runs, in its own order
        req.remove("sortBy");
        String ownOrder = send(post("/api/reports/run"), req, 200).get("rows").toString();
        req.put("sortBy", "salaryOfTheMoon");
        assertThat(send(post("/api/reports/run"), req, 200).get("rows").toString()).isEqualTo(ownOrder);
        List<String> shown = List.of("endDate", "poStatus", "spoc", "startDate", "headcount");
        req.put("columns", List.of("poStatus", "spoc", "startDate", "headcount")); req.put("sortBy", "endDate");
        JsonNode unticked = send(post("/api/reports/run"), req, 200);
        assertThat(unticked.get("columns").toString()).doesNotContain("\"endDate\"");
        req.put("columns", shown);
        req.remove("sortBy");

        // turned off: every row says it again; the flat table never moves values to a parent
        req.put("compact", false);
        JsonNode full = send(post("/api/reports/run"), req, 200);
        assertThat(full.get("columns").toString()).contains("\"poStatus\"");
        assertThat(projectBlock(full.get("rows"), "Arrange Project").get(1).get("spoc").asText()).isEqualTo("Nour Spoc");
        req.put("compact", true); req.put("layout", "table");
        JsonNode flat = send(post("/api/reports/run"), req, 200);
        assertThat(flat.get("columns").toString()).contains("\"spoc\"");
        flat.get("rows").forEach(row -> { if (row.get("poNumber").asText().startsWith("PO-ARR-") && !row.get("poNumber").asText().equals("PO-ARR-9"))
            assertThat(row.get("spoc").asText()).isEqualTo("Nour Spoc"); });

        // the PDF with the chart from the screen, in the order asked for
        req.put("layout", "outline");
        req.put("pdfSections", List.of("chart", "table"));
        req.put("chart", Map.of("kind", "split", "type", "int", "title", "Headcount", "categories", List.of("PO-ARR-1", "PO-ARR-2", "PO-ARR-3"),
                "series", List.of(Map.of("label", "Headcount", "values", List.of(1, 1, 1)))));
        byte[] pdf = mvc.perform(post("/api/reports/export?format=pdf").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(req)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        assertThat(new String(pdf, 0, 5)).isEqualTo("%PDF-");
    }

    @Test
    void dashboardDropDownsNarrowEachOther() throws Exception {
        LocalDate t = clock.today();
        long a = send(post("/api/projects"), Map.of("name", "Facet Alpha Project"), 201).get("id").asLong();
        long b = send(post("/api/projects"), Map.of("name", "Facet Beta Project"), 201).get("id").asLong();
        for (Object[] p : new Object[][]{{"PO-FACET-A", a, "Spoc Alpha"}, {"PO-FACET-B", b, "Spoc Beta"}})
            send(post("/api/purchase-orders"), Map.of("poNumber", p[0], "projectId", p[1], "currency", "EGP", "spocName", p[2],
                    "startDate", t.withDayOfMonth(1).toString(), "endDate", t.plusMonths(6).toString(), "lineItems", List.of(line("1", "Dev", 100, 1))), 201);

        JsonNode f = send(get("/api/dashboard").param("spoc", "Spoc Alpha"), null, 200).get("facets");
        List<String> pos = new ArrayList<>(), projects = new ArrayList<>(), spocs = new ArrayList<>();
        f.get("poNumbers").forEach(x -> pos.add(x.get("value").asText()));
        f.get("projects").forEach(x -> projects.add(x.get("value").asText()));
        f.get("spocs").forEach(x -> spocs.add(x.get("value").asText()));
        assertThat(pos).contains("PO-FACET-A").doesNotContain("PO-FACET-B");
        assertThat(projects).contains("Facet Alpha Project").doesNotContain("Facet Beta Project");
        assertThat(spocs).contains("Spoc Alpha", "Spoc Beta");        // its own choice isn't narrowed, so another SPOC can be added

        // and the other way round: a PO leaves only its SPOC
        JsonNode byPo = send(get("/api/dashboard").param("poNumber", "PO-FACET-B"), null, 200).get("facets");
        List<String> spocsForPo = new ArrayList<>();
        byPo.get("spocs").forEach(x -> spocsForPo.add(x.get("value").asText()));
        assertThat(spocsForPo).containsExactly("Spoc Beta");
    }

    @Test
    void aClosedPoHasNothingRemainingOnTheDashboard() throws Exception {
        LocalDate t = clock.today();
        long projectId = send(post("/api/projects"), Map.of("name", "Closed PO Project"), 201).get("id").asLong();
        long poId = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-CLOSE-RPT", "projectId", projectId, "currency", "EGP",
                "startDate", t.withDayOfMonth(1).toString(), "endDate", t.withDayOfMonth(1).plusMonths(12).minusDays(1).toString(),
                "lineItems", List.of(line("1", "Dev", 1000, 1))), 201).get("id").asLong();
        JsonNode open = send(get("/api/dashboard?poNumber=PO-CLOSE-RPT"), null, 200);
        assertThat(open.get("totals").get("metrics").get("remaining").decimalValue()).isEqualByComparingTo("12000");

        send(patch("/api/purchase-orders/" + poId + "/status"), Map.of("status", "CLOSED"), 200);
        JsonNode closed = send(get("/api/dashboard?poNumber=PO-CLOSE-RPT"), null, 200);
        JsonNode m = closed.get("totals").get("metrics");
        assertThat(m.get("totalValue").decimalValue()).isEqualByComparingTo("12000");
        assertThat(m.get("remaining").decimalValue()).isEqualByComparingTo("0");
        assertThat(m.get("remainingAfterPlan").decimalValue()).isEqualByComparingTo("0");
        assertThat(closed.get("projects").get(0).get("metrics").get("remaining").decimalValue()).isEqualByComparingTo("0");

        send(patch("/api/purchase-orders/" + poId + "/status"), Map.of("status", "ACTIVE"), 200);
        JsonNode reopened = send(get("/api/dashboard?poNumber=PO-CLOSE-RPT"), null, 200);
        assertThat(reopened.get("totals").get("metrics").get("remaining").decimalValue()).isEqualByComparingTo("12000");
    }
}
