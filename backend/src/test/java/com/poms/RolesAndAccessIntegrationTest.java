package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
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

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Roles made by an administrator, users by role, deactivation, hidden sections/fields, admin edits of resigned profiles. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-roles-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class RolesAndAccessIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc admin;

    @BeforeEach
    void setUp() {
        for (var u : new Object[][]{{"qa-roles-admin", UserRole.ADMIN}, {"qa-roles-pmo", UserRole.PMO}}) {
            if (users.existsByUsername((String) u[0])) continue;
            AppUser a = new AppUser((String) u[0], "QA", encoder.encode("qa-pass-123"), (UserRole) u[1]);
            a.setMustChangePassword(false);
            users.save(a);
        }
        admin = as("qa-roles-admin", "PERM_ADMIN", "PERM_EMPLOYEES");
    }

    private MockMvc as(String name, String... perms) {
        SimpleGrantedAuthority[] a = new SimpleGrantedAuthority[perms.length];
        for (int i = 0; i < perms.length; i++) a[i] = new SimpleGrantedAuthority(perms[i]);
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(name).authorities(a))).build();
    }

    private JsonNode call(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private JsonNode userNamed(String username) throws Exception {
        for (JsonNode u : call(admin, get("/api/users"), null, 200)) if (u.get("username").asText().equals(username)) return u;
        throw new AssertionError(username + " not found");
    }

    private static Map<String, Object> editBody(JsonNode d) {
        Map<String, Object> b = new HashMap<>();
        b.put("fullName", d.get("fullName").asText());
        b.put("role", d.get("role").asText());
        b.put("hireDate", d.get("hireDate").asText());
        b.put("email", d.get("email").isNull() ? null : d.get("email").asText());
        b.put("phone", d.get("phone").isNull() ? null : d.get("phone").asText());
        b.put("monthlySalary", d.get("monthlySalary").isNull() ? null : d.get("monthlySalary").decimalValue());
        return b;
    }

    @Test
    void rolesUsersAndWhatEachRoleCanSee() throws Exception {
        // the five presets exist as built-in roles
        JsonNode roles = call(admin, get("/api/roles"), null, 200);
        assertThat(roles.toString()).contains("Administrator").contains("Viewer (read-only)");
        long adminRole = 0;
        for (JsonNode r : roles) if (r.get("administrator").asBoolean()) adminRole = r.get("id").asLong();

        // a role that opens Employees only, can edit them, and hides salaries and contact details
        JsonNode recruiter = call(admin, post("/api/roles"), Map.of("name", "Recruiter", "description", "Candidates only",
                "permissions", List.of("SEE_EMPLOYEES", "EDIT_NAME_ID", "EDIT_CONTACTS", "EDIT_HR", "EDIT_SKILLS", "EDIT_SALARY", "EDIT_BUDGET", "BULK_EDIT", "EMPLOYEE_FILES", "PAST_PO_WORK", "REWARDS_EDIT")), 201);
        long rid = recruiter.get("id").asLong();
        call(admin, post("/api/roles"), Map.of("name", "recruiter", "permissions", List.of()), 409);   // names are unique

        // a user with that role gets exactly its permissions
        JsonNode created = call(admin, post("/api/users"), Map.of("username", "rita.recruiter", "fullName", "Rita Recruiter", "roleId", rid), 201);
        assertThat(created.get("user").get("roleLabel").asText()).isEqualTo("Recruiter");
        assertThat(created.get("user").get("permissions").toString()).contains("SEE_EMPLOYEES").contains("EMPLOYEES").doesNotContain("SEE_SALARY");
        long ritaId = created.get("user").get("id").asLong();

        // editing the role updates its users at once (granting and revoking); a role in use can't be deleted
        call(admin, put("/api/roles/" + rid), Map.of("name", "Recruiter", "permissions", List.of("SEE_EMPLOYEES", "EDIT_NAME_ID", "EDIT_CONTACTS", "EDIT_HR", "EDIT_SKILLS", "EDIT_SALARY", "EDIT_BUDGET", "BULK_EDIT", "EMPLOYEE_FILES", "PAST_PO_WORK", "REWARDS_EDIT", "SEE_CONTACTS")), 200);
        assertThat(userNamed("rita.recruiter").get("permissions").toString()).contains("SEE_CONTACTS");
        call(admin, put("/api/roles/" + rid), Map.of("name", "Recruiter", "permissions", List.of("SEE_EMPLOYEES", "EDIT_NAME_ID", "EDIT_CONTACTS", "EDIT_HR", "EDIT_SKILLS", "EDIT_SALARY", "EDIT_BUDGET", "BULK_EDIT", "EMPLOYEE_FILES", "PAST_PO_WORK", "REWARDS_EDIT")), 200);
        assertThat(userNamed("rita.recruiter").get("permissions").toString()).doesNotContain("SEE_CONTACTS");
        call(admin, delete("/api/roles/" + rid), null, 422);
        // Rita signs in for real: every request uses her role's permissions from the database
        users.findByUsername("rita.recruiter").ifPresent(u -> { u.setMustChangePassword(false); users.save(u); });

        // the Administrator role always keeps every permission and can't be deleted
        JsonNode adm = call(admin, put("/api/roles/" + adminRole), Map.of("name", "Administrator", "permissions", List.of()), 200);
        assertThat(adm.get("permissions").toString()).contains("ADMIN").contains("SEE_SALARY").contains("SEE_POSITION_BUDGET").contains("SEE_MARGINS").contains("SEE_SALARY_INCREASES");
        call(admin, delete("/api/roles/" + adminRole), null, 422);

        // deactivate / reactivate; you can't deactivate yourself
        assertThat(call(admin, put("/api/users/" + ritaId + "/status"), Map.of("enabled", false), 200).get("enabled").asBoolean()).isFalse();
        assertThat(call(admin, put("/api/users/" + ritaId + "/status"), Map.of("enabled", true), 200).get("enabled").asBoolean()).isTrue();
        call(admin, put("/api/users/" + userNamed("qa-roles-admin").get("id").asLong() + "/status"), Map.of("enabled", false), 422);

        // only administrators manage roles
        MockMvc recruiterUser = as("rita.recruiter", "PERM_SEE_EMPLOYEES", "PERM_EMPLOYEES");
        call(recruiterUser, get("/api/roles"), null, 403);

        // what a recruiter sees: no salary or contact details, no invoices or rewards
        JsonNode someone = null;
        for (JsonNode e : call(admin, get("/api/employees?status=HIRED"), null, 200))
            if (!e.get("monthlySalary").isNull() && !e.get("email").isNull()) { someone = e; break; }
        assertThat(someone).isNotNull();
        long pk = someone.get("id").asLong();
        JsonNode full = call(admin, get("/api/employees/" + pk), null, 200);
        JsonNode masked = call(recruiterUser, get("/api/employees/" + pk), null, 200);
        assertThat(masked.get("monthlySalary").isNull()).isTrue();
        assertThat(masked.get("positionBudget").isNull()).isTrue();
        assertThat(masked.get("email").isNull()).isTrue();
        assertThat(masked.get("phone").isNull()).isTrue();
        assertThat(masked.get("fullName").asText()).isEqualTo(full.get("fullName").asText());
        call(recruiterUser, get("/api/invoices"), null, 403);
        call(recruiterUser, get("/api/rewards"), null, 403);
        call(recruiterUser, get("/api/employees/" + pk + "/salary-changes"), null, 403);

        // saving a profile without seeing salary / contacts keeps the stored values
        Map<String, Object> edit = editBody(masked);
        edit.put("fullName", full.get("fullName").asText() + " ");   // a harmless change
        call(recruiterUser, put("/api/employees/" + pk), edit, 200);
        JsonNode after = call(admin, get("/api/employees/" + pk), null, 200);
        assertThat(after.get("monthlySalary").decimalValue()).isEqualByComparingTo(full.get("monthlySalary").decimalValue());
        assertThat(after.get("email").asText()).isEqualTo(full.get("email").asText());
        if (!full.get("positionBudget").isNull())
            assertThat(after.get("positionBudget").decimalValue()).isEqualByComparingTo(full.get("positionBudget").decimalValue());

        // give the role the salary field: Rita sees salaries on her next request
        call(admin, put("/api/roles/" + rid), Map.of("name", "Recruiter", "permissions", List.of("SEE_EMPLOYEES", "EDIT_NAME_ID", "EDIT_CONTACTS", "EDIT_HR", "EDIT_SKILLS", "EDIT_SALARY", "EDIT_BUDGET", "BULK_EDIT", "EMPLOYEE_FILES", "PAST_PO_WORK", "REWARDS_EDIT", "SEE_SALARY")), 200);
        JsonNode withSalary = call(recruiterUser, get("/api/employees/" + pk), null, 200);
        assertThat(withSalary.get("monthlySalary").isNull()).isFalse();
        assertThat(withSalary.get("email").isNull()).isTrue();
        // each field is separate: salary alone shows no position budget, no salary increases
        if (!full.get("positionBudget").isNull()) assertThat(withSalary.get("positionBudget").isNull()).isTrue();
        call(recruiterUser, get("/api/employees/" + pk + "/salary-changes"), null, 403);
        call(admin, put("/api/roles/" + rid), Map.of("name", "Recruiter", "permissions", List.of("SEE_EMPLOYEES", "EDIT_NAME_ID", "EDIT_CONTACTS", "EDIT_HR", "EDIT_SKILLS", "EDIT_SALARY", "EDIT_BUDGET", "BULK_EDIT", "EMPLOYEE_FILES", "PAST_PO_WORK", "REWARDS_EDIT", "SEE_POSITION_BUDGET", "SEE_SALARY_INCREASES")), 200);
        JsonNode withBudget = call(recruiterUser, get("/api/employees/" + pk), null, 200);
        assertThat(withBudget.get("monthlySalary").isNull()).isTrue();
        if (!full.get("positionBudget").isNull()) assertThat(withBudget.get("positionBudget").isNull()).isFalse();
        call(recruiterUser, get("/api/employees/" + pk + "/salary-changes"), null, 200);
        // a deactivated user is signed out on the next request
        call(admin, put("/api/users/" + ritaId + "/status"), Map.of("enabled", false), 200);
        call(recruiterUser, get("/api/employees/" + pk), null, 401);

        // a resigned profile: only an administrator can correct it
        JsonNode resigned = call(admin, get("/api/employees?status=RESIGNED"), null, 200).get(0);
        JsonNode rd = call(admin, get("/api/employees/" + resigned.get("id").asLong()), null, 200);
        Map<String, Object> fix = editBody(rd);
        fix.put("notes", "corrected by admin");
        call(as("qa-roles-pmo", "PERM_EMPLOYEES"), put("/api/employees/" + rd.get("id").asLong()), fix, 422);
        Map<String, Object> adminFix = editBody(rd);
        adminFix.put("fullName", rd.get("fullName").asText().trim() + " Jr");
        assertThat(call(admin, put("/api/employees/" + rd.get("id").asLong()), adminFix, 200).get("fullName").asText()).endsWith(" Jr");
    }

    @Test
    void theDashboardIsASectionThatCanBeSwitchedOff() throws Exception {
        // with the section: the dashboard and its revenue panel
        MockMvc withIt = as("qa-roles-pmo", "PERM_SEE_DASHBOARD", "PERM_SEE_POS");
        assertThat(call(withIt, get("/api/dashboard"), null, 200).get("revenue").isNull()).isFalse();
        // without it: the PO and Projects pages still get their PO data, but the dashboard-only revenue is left out
        // (permissions are read from the saved user on each request, so this one is saved without the Dashboard)
        if (!users.existsByUsername("qa-dash-off")) {
            AppUser off = new AppUser("qa-dash-off", "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
            off.setPermissionSet(java.util.EnumSet.of(com.poms.domain.Permission.SEE_POS));
            off.setMustChangePassword(false);
            users.save(off);
        }
        MockMvc without = as("qa-dash-off", "PERM_SEE_POS");
        JsonNode d = call(without, get("/api/dashboard"), null, 200);
        assertThat(d.get("revenue").isNull()).isTrue();
        assertThat(d.get("purchaseOrders").isArray()).isTrue();
        // every built-in role keeps it
        for (UserRole r : UserRole.values())
            if (r != UserRole.CUSTOM) assertThat(r.defaults()).contains(com.poms.domain.Permission.SEE_DASHBOARD);
    }
}
