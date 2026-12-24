package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.security.SimulatedDateFilter;
import com.poms.service.ClockService;
import com.poms.service.LifecycleService;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** A date moved in the top bar is seen by whoever moved it and by nobody else, and leaves nothing behind (demo data). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-simulated;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class SimulatedDateIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate jdbc;
    @Autowired ClockService clock;
    @Autowired LifecycleService lifecycle;
    @Autowired SimulatedDateFilter simulated;
    MockMvc ann, ben;
    long priya;

    @BeforeEach
    void setUp() {
        account("sim-ann", EnumSet.allOf(Permission.class));
        account("sim-ben", EnumSet.allOf(Permission.class));
        ann = as("sim-ann"); ben = as("sim-ben");
        priya = jdbc.queryForObject("SELECT id FROM employees WHERE employee_id = 'EMP-1003'", Long.class);   // leaves in 12 days
    }

    @AfterEach
    void tidy() { clock.resetEveryone(); }

    private void account(String name, Set<Permission> perms) {
        AppUser u = users.findByUsername(name).orElseGet(() -> new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM));
        u.setPermissionSet(perms);
        u.setMustChangePassword(false);
        users.save(u);
    }

    private MockMvc as(String name) {
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).addFilters(simulated).defaultRequest(get("/").with(csrf()).with(user(name))).build();
    }

    private JsonNode call(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType("application/json").content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isBlank() || !"{[".contains(s.substring(0, 1)) ? null : json.readTree(s);
    }

    private JsonNode move(MockMvc who, int days) throws Exception { return call(who, put("/api/system/date"), Map.of("date", LocalDate.now().plusDays(days).toString()), 200); }
    private String day(MockMvc who) throws Exception { return call(who, get("/api/system/date"), null, 200).get("systemDate").asText(); }
    private JsonNode employee(MockMvc who, long id) throws Exception { return call(who, get("/api/employees/" + id), null, 200); }

    /** Everything the daily job touches, as it is stored. */
    private String stored() {
        return jdbc.queryForList("SELECT id, status, monthly_salary FROM employees ORDER BY id").toString()
                + jdbc.queryForList("SELECT id, active, end_date, end_reason FROM po_assignments ORDER BY id")
                + jdbc.queryForList("SELECT id, status FROM salary_changes ORDER BY id") + jdbc.queryForObject("SELECT COUNT(*) FROM audit_log", Integer.class);
    }

    @Test
    void onlyWhoeverMovedTheDateSeesIt() throws Exception {
        employee(ben, priya);
        String before = stored(), today = LocalDate.now().toString();
        assertThat(move(ann, 20).get("lifecycle").get("resignedEmployeeIds").toString()).contains("EMP-1003");
        assertThat(day(ann)).isEqualTo(LocalDate.now().plusDays(20).toString());
        assertThat(day(ben)).isEqualTo(today);
        for (int i = 0; i < 2; i++) {
            JsonNode hers = employee(ann, priya), his = employee(ben, priya);
            assertThat(hers.get("status").asText()).isEqualTo("RESIGNED");
            assertThat(hers.get("currentAssignment").isNull()).isTrue();
            assertThat(his.get("status").asText()).isEqualTo("RESIGNING");
            assertThat(his.get("currentAssignment").isNull()).isFalse();
        }
        assertThat(call(ann, get("/api/employees?status=RESIGNED"), null, 200).toString()).contains("EMP-1003");
        assertThat(call(ben, get("/api/employees?status=RESIGNED"), null, 200).toString()).doesNotContain("EMP-1003");
        for (String page : List.of("/api/dashboard", "/api/vacancies", "/api/purchase-orders", "/api/talent", "/api/employees/renewals", "/api/invoices", "/api/projects", "/api/settings"))
            call(ann, get(page), null, 200);
        // both at once, each on a day of their own
        move(ben, 5);
        assertThat(employee(ann, priya).get("status").asText()).isEqualTo("RESIGNED");
        assertThat(employee(ben, priya).get("status").asText()).isEqualTo("RESIGNING");
        // the daily job goes on with the real day
        lifecycle.scheduledRun();
        assertThat(clock.today()).isEqualTo(LocalDate.now());
        assertThat(stored()).isEqualTo(before);
        call(ann, delete("/api/system/date"), null, 200);
        assertThat(employee(ann, priya).get("status").asText()).isEqualTo("RESIGNING");
        assertThat(day(ben)).isEqualTo(LocalDate.now().plusDays(5).toString());
        assertThat(stored()).isEqualTo(before);
    }

    @Test
    void aSalaryIncreaseToComeIsSeenButNotApplied() throws Exception {
        long id = 2;
        BigDecimal now = employee(ben, id).get("monthlySalary").decimalValue(), later = now.add(new BigDecimal("1500"));
        LocalDate from = LocalDate.now().plusMonths(2).withDayOfMonth(1);
        JsonNode change = call(ben, post("/api/employees/" + id + "/salary-changes"), Map.of("effectiveDate", from.toString(), "newSalary", later), 200);
        call(ann, put("/api/system/date"), Map.of("date", from.toString()), 200);
        assertThat(employee(ann, id).get("monthlySalary").decimalValue()).isEqualByComparingTo(later);
        assertThat(employee(ben, id).get("monthlySalary").decimalValue()).isEqualByComparingTo(now);
        // what someone else really changes meanwhile is seen on the simulated day too
        call(ben, post("/api/employees/" + id + "/salary-changes/" + change.get("id").asLong() + "/cancel"), null, 200);
        assertThat(employee(ann, id).get("monthlySalary").decimalValue()).isEqualByComparingTo(now);
    }

    @Test
    void nothingSharedIsSavedMeanwhile() throws Exception {
        move(ann, 20);
        String before = stored();
        Map<String, Object> project = Map.of("name", "From the future");
        assertThat(call(ann, post("/api/projects"), project, 422).get("message").asText()).contains("simulated date");
        call(ann, put("/api/employees/" + priya + "/withdraw-resignation"), null, 422);
        call(ann, delete("/api/employees/" + priya), null, 422);
        // reminders of that day can be closed, and are there again on the real one
        call(ann, post("/api/actions/lwd-reminders/snooze"), Map.of("employeeIds", List.of(priya)), 204);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM lwd_reminders WHERE username = 'sim-ann'", Integer.class)).isZero();
        assertThat(stored()).isEqualTo(before);
        // their own things are saved
        call(ann, put("/api/me/title"), Map.of("title", "Planner"), 200);
        assertThat(users.findByUsername("sim-ann").orElseThrow().getTitle()).isEqualTo("Planner");
        // others work on as always
        assertThat(ben.perform(post("/api/projects").contentType("application/json").content(json.writeValueAsString(project))).andReturn().getResponse().getStatus()).isNotEqualTo(422);
    }

    @Test
    void itEndsWithTheSignInThePermissionOrTheSwitch() throws Exception {
        move(ann, 20);
        call(ann, post("/api/auth/logout"), null, 204);
        assertThat(day(ann)).isEqualTo(LocalDate.now().toString());

        account("sim-cat", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.SIMULATE_DATE));
        MockMvc cat = as("sim-cat");
        move(cat, 20);
        assertThat(employee(cat, priya).get("status").asText()).isEqualTo("RESIGNED");
        account("sim-cat", EnumSet.of(Permission.SEE_EMPLOYEES));
        assertThat(employee(cat, priya).get("status").asText()).isEqualTo("RESIGNING");
        call(cat, put("/api/system/date"), Map.of("date", LocalDate.now().plusDays(3).toString()), 403);

        move(ann, 20);
        jdbc.update("DELETE FROM system_settings WHERE setting_key = 'system.date_simulation'");
        jdbc.update("INSERT INTO system_settings (setting_key, setting_value) VALUES ('system.date_simulation', 'false')");
        try {
            assertThat(employee(ann, priya).get("status").asText()).isEqualTo("RESIGNING");
            call(ann, put("/api/system/date"), Map.of("date", LocalDate.now().plusDays(3).toString()), 422);
        } finally { jdbc.update("DELETE FROM system_settings WHERE setting_key = 'system.date_simulation'"); }
    }
}
