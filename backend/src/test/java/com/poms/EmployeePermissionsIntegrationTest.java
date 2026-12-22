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

/** The employee change permissions work one by one: add, fill a vacancy, edit, resign/renew, re-allocate. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-emp-perms-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class EmployeePermissionsIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    static int seq = 0;

    @BeforeEach
    void setUp() {
        account("qa-perm-admin", EnumSet.allOf(Permission.class));
        account("qa-perm-filler", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EMPLOYEES_FILL));
        account("qa-perm-adder", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EMPLOYEES_ADD));
        // HR: sees everything a person has, changes only HR details, nothing on POs
        account("qa-perm-hr", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.SEE_POS, Permission.SEE_SALARY, Permission.SEE_CONTACTS, Permission.EDIT_HR));
        account("qa-perm-editor", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EDIT_NAME_ID, Permission.EDIT_CONTACTS, Permission.EDIT_HR, Permission.EDIT_SKILLS, Permission.EDIT_SALARY, Permission.EDIT_BUDGET, Permission.BULK_EDIT, Permission.EMPLOYEE_FILES, Permission.PAST_PO_WORK, Permission.REWARDS_EDIT));
    }

    private void account(String name, Set<Permission> perms) {
        if (users.existsByUsername(name)) return;
        AppUser u = new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
        u.setPermissionSet(perms);
        u.setMustChangePassword(false);
        users.save(u);
    }

    /** Requests use the user's real permissions from the database. */
    private MockMvc as(String name) {
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(name).authorities(new SimpleGrantedAuthority("PERM_SEE_EMPLOYEES")))).build();
    }

    private JsonNode call(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private Map<String, Object> person(String name, Object... allocation) {
        int n = ++seq;
        Map<String, Object> b = new HashMap<>(Map.of("autoGenerateId", true, "fullName", name, "email", "perm" + n + "@example.test",
                "phone", "+20124000" + (100 + n), "role", "Dev", "hireDate", clock.today().toString()));
        for (int i = 0; i < allocation.length; i += 2) b.put((String) allocation[i], allocation[i + 1]);
        return b;
    }

    @Test
    void profileFieldsShowWhenTheyWereLastChanged() throws Exception {
        MockMvc admin = as("qa-perm-admin");
        LocalDate t = clock.today();
        long projectId = call(admin, get("/api/projects"), null, 200).get(0).get("id").asLong();
        JsonNode po = call(admin, post("/api/purchase-orders"), Map.of("poNumber", "PO-FIELD-UPD", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(1).toString(), "endDate", t.plusMonths(11).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2),
                        Map.of("lineNumber", "20", "description", "QA Lead", "monthlyRate", 35000, "headcount", 2))), 201);
        Map<String, Object> p = person("Field Dates", "lineItemId", po.get("lineItems").get(0).get("id").asLong());
        long pk = call(admin, post("/api/employees"), p, 201).get("id").asLong();

        // just added: nothing has been changed yet
        assertThat(call(admin, get("/api/employees/" + pk + "/field-updates"), null, 200).size()).isZero();

        // only the role changes; fields sent again with the same value don't count
        Map<String, Object> edit = new HashMap<>(Map.of("fullName", p.get("fullName"), "email", p.get("email"), "phone", p.get("phone"),
                "role", "Senior Dev", "hireDate", p.get("hireDate")));
        call(admin, put("/api/employees/" + pk), edit, 200);
        Map<String, JsonNode> updates = new HashMap<>();
        call(admin, get("/api/employees/" + pk + "/field-updates"), null, 200).forEach(u -> updates.put(u.get("field").asText(), u));
        assertThat(updates).containsKey("role").doesNotContainKeys("fullName", "email", "phone", "hireDate");
        assertThat(updates.get("role").get("by").asText()).isEqualTo("qa-perm-admin");
        assertThat(updates.get("role").get("at").asText()).isNotBlank();

        // re-allocated to another line item, taking that line's title (asked in the re-allocation)
        long line20 = po.get("lineItems").get(1).get("id").asLong();
        JsonNode moved = call(admin, post("/api/employees/" + pk + "/transfer"), Map.of("lineItemId", line20,
                "effectiveDate", t.plusDays(1).toString(), "newRole", "QA Lead"), 200);
        assertThat(moved.get("role").asText()).isEqualTo("QA Lead");
        assertThat(call(admin, get("/api/audit?limit=5"), null, 200).toString()).contains("title Senior Dev → QA Lead");

        // changes made elsewhere count too: setting a last working day
        call(admin, put("/api/employees/" + pk + "/last-working-day"), Map.of("lastWorkingDay", t.plusDays(30).toString(), "requireReplacement", false), 200);
        List<String> fields = new ArrayList<>();
        call(admin, get("/api/employees/" + pk + "/field-updates"), null, 200).forEach(u -> fields.add(u.get("field").asText()));
        assertThat(fields).contains("lastWorkingDay", "role");
    }

    @Test
    void eachEmployeePermissionStandsAlone() throws Exception {
        MockMvc admin = as("qa-perm-admin"), filler = as("qa-perm-filler"), adder = as("qa-perm-adder"), editor = as("qa-perm-editor");
        LocalDate t = clock.today();
        long projectId = call(admin, get("/api/projects"), null, 200).get(0).get("id").asLong();
        JsonNode po = call(admin, post("/api/purchase-orders"), Map.of("poNumber", "PO-PERMS", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(1).toString(), "endDate", t.plusMonths(11).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 4))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();
        long vacancy = call(admin, post("/api/vacancies"), Map.of("projectId", projectId, "role", "Dev", "seniority", "Mid", "lineItemId", line), 201).get("id").asLong();

        // only "Fill vacant positions": can hire into the vacancy, not onto a free slot
        call(filler, post("/api/employees"), person("Free Slot Refused", "lineItemId", line), 403);
        JsonNode filled = call(filler, post("/api/employees"), person("Vacancy Filled", "vacancyId", vacancy), 201);
        long pk = filled.get("id").asLong();
        // ... and can't edit, resign or move anyone
        Map<String, Object> edit = new HashMap<>(Map.of("fullName", "Vacancy Filled Renamed", "role", "Dev", "hireDate", t.toString()));
        call(filler, put("/api/employees/" + pk), edit, 403);
        call(filler, put("/api/employees/" + pk + "/last-working-day"), Map.of("lastWorkingDay", t.plusDays(30).toString(), "requireReplacement", false), 403);

        // only "Add new candidates": a free slot yes, a vacancy no
        long vacancy2 = call(admin, post("/api/vacancies"), Map.of("projectId", projectId, "role", "Dev", "seniority", "Mid", "lineItemId", line, "allowDuplicate", true), 201).get("id").asLong();
        call(adder, post("/api/employees"), person("Vacancy Refused", "vacancyId", vacancy2), 403);
        call(adder, post("/api/employees"), person("Added On Slot", "lineItemId", line, "additionalHeadcount", true), 201);

        // only "Edit employee profiles": edits, but no onboarding and no resignations
        call(editor, put("/api/employees/" + pk), edit, 200);
        call(editor, post("/api/employees"), person("Editor Cannot Add", "lineItemId", line, "additionalHeadcount", true), 403);
        call(editor, put("/api/employees/" + pk + "/last-working-day"), Map.of("lastWorkingDay", t.plusDays(30).toString(), "requireReplacement", false), 403);

        // the catalog offers the five separately
        List<String> keys = new ArrayList<>();
        call(admin, get("/api/users/catalog"), null, 200).get("permissions").forEach(p -> keys.add(p.get("key").asText()));
        assertThat(keys).contains("EMPLOYEES_ADD", "EMPLOYEES_FILL", "EDIT_NAME_ID", "EDIT_CONTACTS", "EDIT_HR", "EDIT_SKILLS", "EDIT_SALARY", "EDIT_BUDGET", "BULK_EDIT", "EMPLOYEE_FILES", "PAST_PO_WORK", "REWARDS_EDIT", "EMPLOYEES_RESIGN", "EMPLOYEES_MOVE").doesNotContain("EMPLOYEES");
    }

    /** What the Edit window sends back: every field as stored, with the changes on top. */
    private Map<String, Object> echo(JsonNode d, Map<String, Object> changes) {
        Map<String, Object> extra = new HashMap<>();
        for (String k : List.of("shortName", "team", "recruiter", "noticePeriod", "positionBudget", "resignationReason", "resignedOn", "notes", "contractEndDate", "seniority"))
            extra.put(k, d.get(k).isNull() ? null : d.get(k).isNumber() ? d.get(k).decimalValue() : d.get(k).asText());
        Map<String, Object> b = new HashMap<>();
        for (String k : List.of("employeeId", "fullName", "email", "phone", "role", "hireDate", "monthlySalary", "skills", "experienceYears"))
            b.put(k, d.get(k).isNull() ? null : d.get(k).isNumber() ? d.get(k).numberValue() : d.get(k).asText());
        b.put("extra", extra);
        changes.forEach((k, v) -> { if (extra.containsKey(k)) extra.put(k, v); else b.put(k, v); });
        return b;
    }

    @Test
    void hrDetailsCanBeEditedWithoutAnythingElse() throws Exception {
        MockMvc admin = as("qa-perm-admin"), hr = as("qa-perm-hr");
        LocalDate t = clock.today();
        long projectId = call(admin, get("/api/projects"), null, 200).get(0).get("id").asLong();
        JsonNode po = call(admin, post("/api/purchase-orders"), Map.of("poNumber", "PO-HR-ONLY", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(1).toString(), "endDate", t.plusMonths(11).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 3))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();
        Map<String, Object> p = person("Hr Only Person", "lineItemId", line);
        p.put("monthlySalary", 20000);
        long pk = call(admin, post("/api/employees"), p, 201).get("id").asLong();
        JsonNode d = call(hr, get("/api/employees/" + pk), null, 200);

        // HR details save; the rest comes back unchanged and is fine
        JsonNode saved = call(hr, put("/api/employees/" + pk), echo(d, Map.of("role", "Senior Dev", "seniority", "Senior", "recruiter", "Mona", "noticePeriod", "1 month")), 200);
        assertThat(saved.get("role").asText()).isEqualTo("Senior Dev");
        assertThat(saved.get("seniority").asText()).isEqualTo("Senior");
        d = saved;
        // the name, the salary and the contact details are refused, each saying which permission it needs
        JsonNode err = call(hr, put("/api/employees/" + pk), echo(d, Map.of("fullName", "Renamed Person", "monthlySalary", 25000, "email", "changed@example.test")), 403);
        assertThat(err.get("fieldErrors").get("fullName").asText()).contains("Name & Employee ID");
        assertThat(err.get("fieldErrors").get("monthlySalary").asText()).contains("Salary");
        assertThat(err.get("fieldErrors").get("email").asText()).contains("Contact details");
        assertThat(call(admin, get("/api/employees/" + pk), null, 200).get("fullName").asText()).isEqualTo("Hr Only Person");

        // nothing on POs or positions, no bulk edit, no moving people
        call(hr, post("/api/purchase-orders"), Map.of("poNumber", "PO-HR-REFUSED", "projectId", projectId, "currency", "EGP",
                "startDate", t.toString(), "endDate", t.plusMonths(6).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 1000, "headcount", 1))), 403);
        call(hr, post("/api/vacancies"), Map.of("projectId", projectId, "role", "Dev", "seniority", "Mid", "lineItemId", line), 403);
        call(hr, post("/api/employees/bulk/edit"), Map.of("employeeIds", List.of(pk), "recruiter", "Someone"), 403);
        call(hr, post("/api/employees/" + pk + "/transfer"), Map.of("lineItemId", line, "effectiveDate", t.toString()), 403);
    }
}
