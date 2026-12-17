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

/** Multi-term search, bulk actions, merging POs and employees, and reports (with their access rules). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-bulk-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class BulkMergeReportsIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc admin;
    static int seq = 0;   // shared by both tests: they use the same database, emails must stay unique

    @BeforeEach
    void setUp() {
        account("qa-bulk-admin", EnumSet.allOf(Permission.class));
        account("qa-bulk-editor", EnumSet.of(Permission.EMPLOYEES_ADD, Permission.EMPLOYEES_FILL, Permission.EDIT_NAME_ID, Permission.EDIT_CONTACTS, Permission.EDIT_HR, Permission.EDIT_SKILLS, Permission.EDIT_SALARY, Permission.EDIT_BUDGET, Permission.BULK_EDIT, Permission.EMPLOYEE_FILES, Permission.PAST_PO_WORK, Permission.REWARDS_EDIT, Permission.EMPLOYEES_RESIGN, Permission.EMPLOYEES_MOVE, Permission.PO_EDIT, Permission.PO_LINES, Permission.PO_PRICES, Permission.POSITIONS, Permission.POSITION_PO, Permission.SPOC_DIRECTORY, Permission.SEE_EMPLOYEES, Permission.SEE_REPORTS));
        account("qa-bulk-noreports", EnumSet.of(Permission.SEE_EMPLOYEES));
        admin = as("qa-bulk-admin");
    }

    private void account(String name, Set<Permission> perms) {
        if (users.existsByUsername(name)) return;
        AppUser u = new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
        u.setPermissionSet(perms);
        u.setMustChangePassword(false);
        users.save(u);
    }

    /** Every request re-reads the user's permissions from the database, so the mock only names the user. */
    private MockMvc as(String name) {
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(name).authorities(new SimpleGrantedAuthority("PERM_SEE_EMPLOYEES")))).build();
    }

    private JsonNode call(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() || !s.trim().startsWith("{") && !s.trim().startsWith("[") ? null : json.readTree(s);
    }

    private long po(String number, String currency, List<Map<String, Object>> lines) throws Exception {
        LocalDate t = clock.today();
        long projectId = call(admin, get("/api/projects"), null, 200).get(0).get("id").asLong();
        return call(admin, post("/api/purchase-orders"), Map.of("poNumber", number, "projectId", projectId, "currency", currency,
                "startDate", t.minusMonths(3).toString(), "endDate", t.plusMonths(9).toString(), "lineItems", lines), 201).get("id").asLong();
    }

    private JsonNode hire(String name, long line, LocalDate hired) throws Exception {
        int n = ++seq;
        Map<String, Object> b = new HashMap<>(Map.of("autoGenerateId", true, "fullName", name, "email", "bulk" + n + "@example.test",
                "phone", "+20111000" + (100 + n), "role", "Dev", "hireDate", hired.toString(), "lineItemId", line, "additionalHeadcount", true));
        return call(admin, post("/api/employees"), b, 201);
    }

    @Test
    void mergeTwoProjects() throws Exception {
        LocalDate t = clock.today();
        long keep = call(admin, post("/api/projects"), Map.of("name", "Merge Keep Project", "clientName", "ACME"), 201).get("id").asLong();
        long gone = call(admin, post("/api/projects"), Map.of("name", "Merge Gone Project", "description", "old name for the same work"), 201).get("id").asLong();
        long po = call(admin, post("/api/purchase-orders"), Map.of("poNumber", "PO-PRJ-MERGE", "projectId", gone, "currency", "EGP",
                "startDate", t.minusMonths(1).toString(), "endDate", t.plusMonths(11).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2))), 201).get("id").asLong();
        long line = call(admin, get("/api/purchase-orders/" + po), null, 200).get("lineItems").get(0).get("id").asLong();
        long person = hire("Pia Project", line, t.minusDays(10)).get("id").asLong();
        call(admin, post("/api/vacancies"), Map.of("projectId", gone, "role", "Waiting for a PO"), 201);   // position with no PO yet

        call(as("qa-bulk-editor"), post("/api/projects/merge"), Map.of("keepId", keep, "removeId", gone), 403);   // needs Delete + Projects
        call(admin, post("/api/projects/merge"), Map.of("keepId", keep, "removeId", keep), 422);
        JsonNode r = call(admin, post("/api/projects/merge"), Map.of("keepId", keep, "removeId", gone), 200);
        assertThat(r.get("details").toString()).contains("1 PO(s) moved").contains("1 position(s) moved");

        List<String> names = new ArrayList<>();
        call(admin, get("/api/projects"), null, 200).forEach(p -> names.add(p.get("name").asText()));
        assertThat(names).contains("Merge Keep Project").doesNotContain("Merge Gone Project");
        assertThat(call(admin, get("/api/purchase-orders/" + po), null, 200).get("projectName").asText()).isEqualTo("Merge Keep Project");
        assertThat(call(admin, get("/api/employees/" + person), null, 200).get("currentAssignment").get("projectName").asText()).isEqualTo("Merge Keep Project");
        boolean moved = false;
        for (JsonNode v : call(admin, get("/api/vacancies?status=OPEN"), null, 200))
            if (v.get("role").asText().equals("Waiting for a PO")) moved = v.get("projectName").asText().equals("Merge Keep Project");
        assertThat(moved).isTrue();
    }

    @Test
    void searchManyBulkActionsMergeAndReports() throws Exception {
        LocalDate t = clock.today();
        // ---- search several HR codes at once (comma, new line)
        JsonNode hired = call(admin, get("/api/employees?status=HIRED"), null, 200);
        String a = hired.get(0).get("employeeId").asText(), b = hired.get(1).get("employeeId").asText();
        JsonNode found = call(admin, get("/api/employees").param("q", a + ",\n" + b), null, 200);
        List<String> codes = new ArrayList<>();
        found.forEach(e -> codes.add(e.get("employeeId").asText()));
        assertThat(codes).contains(a, b);
        // ---- the same search limited to one field
        JsonNode byCode = call(admin, get("/api/employees").param("q", a + ", " + b).param("field", "hrCode"), null, 200);
        byCode.forEach(e -> assertThat(e.get("employeeId").asText().contains(a) || e.get("employeeId").asText().contains(b)).isTrue());
        assertThat(byCode.size()).isGreaterThanOrEqualTo(2);
        // a name searched in the HR code field finds nobody; in the name field it finds that person
        String name = hired.get(0).get("fullName").asText();
        assertThat(call(admin, get("/api/employees").param("q", name).param("field", "hrCode"), null, 200).size()).isZero();
        JsonNode byName = call(admin, get("/api/employees").param("q", name).param("field", "name"), null, 200);
        assertThat(byName.size()).isGreaterThanOrEqualTo(1);
        byName.forEach(e -> assertThat(e.get("fullName").asText().toLowerCase()).contains(name.toLowerCase()));
        call(admin, get("/api/employees").param("q", a).param("field", "salary"), null, 400);

        // ---- bulk edit and bulk last working day
        long p1 = hired.get(0).get("id").asLong(), p2 = hired.get(1).get("id").asLong();
        JsonNode edited = call(admin, post("/api/employees/bulk/edit"), Map.of("employeeIds", List.of(p1, p2), "team", "Bulk Team"), 200);
        assertThat(edited.get("succeeded").asInt()).isEqualTo(2);
        assertThat(call(admin, get("/api/employees/" + p1), null, 200).get("team").asText()).isEqualTo("Bulk Team");
        JsonNode left = call(admin, post("/api/employees/bulk/last-working-day"),
                Map.of("employeeIds", List.of(p1, p2), "lastWorkingDay", t.plusDays(40).toString(), "requireReplacement", false, "reason", "Project ended"), 200);
        assertThat(left.get("succeeded").asInt()).isEqualTo(2);
        JsonNode p1now = call(admin, get("/api/employees/" + p1), null, 200);
        assertThat(p1now.get("status").asText()).isEqualTo("RESIGNING");
        assertThat(p1now.get("resignationReason").asText()).isEqualTo("Project ended");
        byte[] xlsx = admin.perform(get("/api/employees/export").param("ids", p1 + "," + p2)).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        assertThat(new String(xlsx, 0, 2)).isEqualTo("PK");   // an .xlsx is a zip file

        // ---- merge POs: lines move, a clashing line number is renumbered, people follow their line
        long keepPo = po("PO-MERGE-KEEP", "EGP", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2),
                Map.of("lineNumber", "20", "description", "QA", "monthlyRate", 20000, "headcount", 1)));
        long gonePo = po("PO-MERGE-GONE", "EGP", List.of(Map.of("lineNumber", "10", "description", "BA", "monthlyRate", 25000, "headcount", 1)));
        long goneLine = call(admin, get("/api/purchase-orders/" + gonePo), null, 200).get("lineItems").get(0).get("id").asLong();
        JsonNode worker = hire("Mona Merge", goneLine, t.minusMonths(1));
        long usdPo = po("PO-MERGE-USD", "USD", List.of(Map.of("lineNumber", "10", "description", "X", "monthlyRate", 100, "headcount", 1)));
        call(admin, post("/api/purchase-orders/merge"), Map.of("keepId", keepPo, "removeId", usdPo), 422);          // currencies differ
        call(as("qa-bulk-editor"), post("/api/purchase-orders/merge"), Map.of("keepId", keepPo, "removeId", gonePo), 403);   // needs Delete
        JsonNode merged = call(admin, post("/api/purchase-orders/merge"), Map.of("keepId", keepPo, "removeId", gonePo), 200);
        assertThat(merged.get("details").toString()).contains("line 10 becomes line 30");
        call(admin, get("/api/purchase-orders/" + gonePo), null, 404);
        JsonNode keptPo = call(admin, get("/api/purchase-orders/" + keepPo), null, 200);
        assertThat(keptPo.get("lineItems").size()).isEqualTo(3);
        JsonNode w = call(admin, get("/api/employees/" + worker.get("id").asLong()), null, 200);
        assertThat(w.get("currentAssignment").get("poNumber").asText()).isEqualTo("PO-MERGE-KEEP");
        assertThat(w.get("currentAssignment").get("lineNumber").asText()).isEqualTo("30");

        // ---- merge employees: a duplicate record (resigned) folds into the active one
        long line10 = keptPo.get("lineItems").get(0).get("id").asLong();
        JsonNode dupe = hire("Mona M. Duplicate", line10, t.minusMonths(2));
        long dupeId = dupe.get("id").asLong(), workerId = worker.get("id").asLong();
        call(admin, post("/api/employees/merge"), Map.of("keepId", workerId, "removeId", dupeId), 422);               // both on a PO
        call(admin, put("/api/employees/" + dupeId + "/last-working-day"), Map.of("lastWorkingDay", t.minusDays(1).toString(), "requireReplacement", false), 200);
        call(admin, post("/api/employees/merge"), Map.of("keepId", dupeId, "removeId", workerId), 422);               // keep the active one
        JsonNode em = call(admin, post("/api/employees/merge"), Map.of("keepId", workerId, "removeId", dupeId), 200);
        assertThat(em.get("details").toString()).contains("1 PO assignment(s) moved");
        call(admin, get("/api/employees/" + dupeId), null, 404);
        JsonNode keptEmp = call(admin, get("/api/employees/" + workerId), null, 200);
        assertThat(keptEmp.get("poHistory").size()).isEqualTo(1);
        assertThat(keptEmp.get("hireDate").asText()).isEqualTo(t.minusMonths(2).toString());   // the earlier hire date
        assertThat(keptEmp.get("status").asText()).isEqualTo("HIRED");

        // ---- reports
        JsonNode options = call(admin, get("/api/reports/options"), null, 200);
        assertThat(options.get("datasets").toString()).contains("workforce").contains("employees").contains("pos").contains("billing");
        JsonNode monthly = call(admin, post("/api/reports/run"), Map.of("dataset", "workforce", "groupBy", "month"), 200);
        assertThat(monthly.get("rows").size()).isEqualTo(12);
        JsonNode lastMonth = monthly.get("rows").get(11);
        assertThat(lastMonth.get("headcount").asInt()).isPositive();
        assertThat(lastMonth.has("salary")).isTrue();
        JsonNode byProject = call(admin, post("/api/reports/run"), Map.of("dataset", "workforce", "groupBy", "project"), 200);
        assertThat(byProject.get("totals").get("headcount").asInt()).isEqualTo(lastMonth.get("headcount").asInt());
        JsonNode list = call(admin, post("/api/reports/run"), Map.of("dataset", "employees", "filter", "left",
                "from", t.toString(), "to", t.plusDays(60).toString(), "columns", List.of("employeeId", "fullName", "lastWorkingDay", "salary")), 200);
        assertThat(list.toString()).contains(a).contains(b);
        call(admin, post("/api/reports/run"), Map.of("dataset", "pos", "groupBy", "line", "filter", "overlap"), 200);
        call(admin, post("/api/reports/run"), Map.of("dataset", "billing", "groupBy", "project"), 200);
        byte[] rx = admin.perform(post("/api/reports/export").contentType(MediaType.APPLICATION_JSON)
                .content("{\"dataset\":\"workforce\",\"groupBy\":\"team\"}")).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        assertThat(new String(rx, 0, 2)).isEqualTo("PK");
        // what other roles get: no salaries, no billing; no Reports section at all
        MockMvc editor = as("qa-bulk-editor");
        JsonNode limited = call(editor, post("/api/reports/run"), Map.of("dataset", "workforce"), 200);
        assertThat(limited.get("rows").get(0).has("salary")).isFalse();
        List<String> datasets = new ArrayList<>();
        call(editor, get("/api/reports/options"), null, 200).get("datasets").forEach(x -> datasets.add(x.get("key").asText()));
        assertThat(datasets).containsExactly("projects", "workforce", "employees", "pos");
        call(editor, post("/api/reports/run"), Map.of("dataset", "billing"), 422);
        call(as("qa-bulk-noreports"), post("/api/reports/run"), Map.of("dataset", "workforce"), 403);
    }
}
