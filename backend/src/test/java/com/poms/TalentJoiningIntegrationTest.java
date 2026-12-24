package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.service.ClockService;
import com.poms.service.TalentService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The Talent Pool: who may do what, what happens to the other positions on an acceptance, hiring, and nobody lost or left behind. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-talent-joining;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class TalentJoiningIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    @Autowired TalentService talent;
    @Autowired JdbcTemplate jdbc;
    static int seq = 0;
    MockMvc admin, viewer, recruiter, lead, hirer, outsider;

    @BeforeEach
    void setUp() {
        // whoever joins today has left the pool, whatever the time of day the tests run at
        if (jdbc.update("UPDATE system_settings SET setting_value = '00:00' WHERE setting_key = 'talent.vanish_time'") == 0)
            jdbc.update("INSERT INTO system_settings (setting_key, setting_value) VALUES ('talent.vanish_time', '00:00')");
        if (!users.existsByUsername("t-admin")) {
            AppUser u = new AppUser("t-admin", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            u.setMustChangePassword(false);
            users.save(u);
        }
        // everything a built-in role sees, but not the Talent Pool
        account("t-outsider", with(Permission.seeEverything(), Permission.AUDIT));
        account("t-viewer", EnumSet.of(Permission.SEE_TALENT));
        account("t-recruiter", EnumSet.of(Permission.SEE_TALENT, Permission.TALENT_EDIT));
        account("t-lead", EnumSet.of(Permission.SEE_TALENT, Permission.TALENT_EDIT, Permission.TALENT_DECIDE, Permission.AUDIT));
        account("t-hirer", with(Permission.seeEverything(), Permission.EMPLOYEES_FILL, Permission.HIRE_WITHOUT_PO));
        admin = as("t-admin"); viewer = as("t-viewer"); recruiter = as("t-recruiter"); lead = as("t-lead"); hirer = as("t-hirer"); outsider = as("t-outsider");
    }

    private static Set<Permission> with(Set<Permission> s, Permission... more) { Set<Permission> o = EnumSet.copyOf(s); o.addAll(List.of(more)); return o; }

    private void account(String name, Set<Permission> perms) {
        if (users.existsByUsername(name)) return;
        AppUser u = new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
        u.setPermissionSet(perms);
        u.setMustChangePassword(false);
        users.save(u);
    }

    private MockMvc as(String name) {
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf()).with(user(name))).build();
    }

    private JsonNode call(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType("application/json").content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isBlank() ? null : json.readTree(s);
    }

    private long project(String name) throws Exception {
        for (JsonNode p : call(admin, get("/api/projects"), null, 200)) if (p.get("name").asText().equals(name)) return p.get("id").asLong();
        throw new AssertionError(name);
    }

    private long position(String project, String role) throws Exception {
        return call(admin, post("/api/vacancies"), Map.of("projectId", project(project), "role", role), 201).get("id").asLong();
    }

    private Map<String, Object> person(String name, Long... on) {
        int n = ++seq;
        Map<String, Object> m = new HashMap<>(Map.of("fullName", name, "role", "Senior Backend Developer", "email", "talent" + n + "@example.test",
                "phone", "+2010999" + (10000 + n), "experienceYears", 6, "skills", "Java, Kafka", "vacancyIds", List.of(on)));
        return m;
    }

    private long add(String name, Long... on) throws Exception { return call(recruiter, post("/api/talent/candidates"), person(name, on), 201).get("id").asLong(); }

    private JsonNode find(MockMvc who, long id) throws Exception {
        for (JsonNode c : call(who, get("/api/talent"), null, 200).get("candidates")) if (c.get("id").asLong() == id) return c;
        return null;
    }

    /** {position: status} as the user sees it. */
    private Map<Long, String> on(MockMvc who, long id) throws Exception {
        Map<Long, String> m = new HashMap<>();
        for (JsonNode a : find(who, id).get("applications")) m.put(a.get("vacancyId").asLong(), a.get("status").asText());
        return m;
    }

    private static String c(long id, String rest) { return "/api/talent/candidates/" + id + rest; }

    private Map<String, Object> hireBody(JsonNode pre, Object hireDate, boolean pending) {
        Map<String, Object> b = new HashMap<>();
        b.put("autoGenerateId", true); b.put("fullName", pre.get("fullName").asText()); b.put("email", pre.get("email").asText()); b.put("phone", pre.get("phone").asText());
        b.put("role", pre.get("role").asText()); b.put("vacancyId", pre.get("vacancyId").asLong()); b.put("talentCandidateId", pre.get("candidateId").asLong());
        b.put("hireDate", hireDate); b.put("hireDatePending", pending);
        b.put("extra", new HashMap<>(Map.of("seniority", pre.get("seniority").isNull() ? "Mid" : pre.get("seniority").asText())));
        return b;
    }

    private JsonNode at(MockMvc who, long v) throws Exception {
        for (JsonNode p : call(who, get("/api/talent"), null, 200).get("positions")) if (p.get("id").asLong() == v) return p;
        return null;
    }
    private void vanishTime(String t) { jdbc.update("UPDATE system_settings SET setting_value = ? WHERE setting_key = 'talent.vanish_time'", t); }
    private long hire(long id, Object date) throws Exception {
        return call(hirer, post("/api/employees"), hireBody(call(hirer, get("/api/talent/hire/" + id), null, 200), date, date == null), 201).get("id").asLong();
    }
    private void joining(long id, long v, String date) throws Exception {
        Map<String, Object> b = new HashMap<>(); b.put("date", date);
        call(lead, put(c(id, "/decision/joining/" + v)), b, 200);
    }
    private Set<Long> farewells(MockMvc who) throws Exception {
        Set<Long> out = new java.util.HashSet<>();
        call(who, get("/api/talent"), null, 200).get("farewells").forEach(x -> out.add(x.asLong()));
        return out;
    }

    @Test
    void acceptedStaysUntilTheyJoinAndOnlyTheExceptionTakesMore() throws Exception {
        long v = position("Orion Data Platform", "Joiner"), id = add("Lina Marble", v), backup = add("Omar Pebble", v), extra = add("Sara Shell"), last = add("Nada Leaf");
        call(lead, post(c(id, "/decision/accept/" + v)), null, 200);
        assertThat(at(viewer, v).get("joining").get("onboarded").asBoolean()).isFalse();
        assertThat(at(viewer, v).get("joining").get("date").isNull()).isTrue();
        call(recruiter, post(c(extra, "/positions")), Map.of("vacancyIds", List.of(v)), 422);
        // only whoever decides sets the date or makes the exception
        call(recruiter, put(c(id, "/decision/joining/" + v)), Map.of("date", "2027-01-03"), 403);
        call(recruiter, put(c(id, "/decision/more/" + v)), Map.of("open", true), 403);
        String day = clock.today().plusDays(20).toString();
        joining(id, v, day);
        assertThat(call(hirer, get("/api/talent/hire/" + id), null, 200).get("joinDate").asText()).isEqualTo(day);
        call(lead, put(c(id, "/decision/more/" + v)), Map.of("open", true, "reason", "Second option"), 200);
        call(recruiter, post(c(extra, "/positions")), Map.of("vacancyIds", List.of(v)), 200);
        call(lead, post(c(extra, "/decision/accept/" + v)), null, 422);
        // onboarded without a date: still here, and the exception goes on
        long e = hire(id, null);
        JsonNode j = at(viewer, v).get("joining");
        assertThat(j.get("onboarded").asBoolean()).isTrue();
        assertThat(j.get("more").asBoolean()).isTrue();
        assertThat(j.get("vanishIn").isNull()).isTrue();
        assertThat(on(viewer, id)).containsEntry(v, "ACCEPTED");
        assertThat(on(viewer, backup)).containsEntry(v, "IN");
        call(recruiter, post(c(last, "/positions")), Map.of("vacancyIds", List.of(v)), 200);
        call(lead, post(c(last, "/decision/accept/" + v)), null, 422);
        call(lead, put(c(id, "/decision/more/" + v)), Map.of("open", false), 200);
        call(recruiter, post(c(last, "/positions/remove")), Map.of("vacancyIds", List.of(v)), 200);
        call(recruiter, post(c(last, "/positions")), Map.of("vacancyIds", List.of(v)), 422);
        // hired people are no longer changed here, only read
        call(lead, post(c(id, "/decision/undo-accept/" + v)), null, 404);
        call(viewer, get(c(id, "/history")), null, 200);
        // the date is the employee's own: set, moved and cleared from here
        joining(id, v, day);
        assertThat(call(admin, get("/api/employees/" + e), null, 200).get("hireDate").asText()).isEqualTo(day);
        joining(id, v, clock.today().plusDays(5).toString());
        assertThat(call(admin, get("/api/employees/" + e), null, 200).get("hireDate").asText()).isEqualTo(clock.today().plusDays(5).toString());
        joining(id, v, null);
        assertThat(call(admin, get("/api/employees/" + e), null, 200).get("hireDatePending").asBoolean()).isTrue();
    }

    @Test
    void vanishesOnTheDayOnceForEachWhoMayWatch() throws Exception {
        account("t-watcher", EnumSet.of(Permission.SEE_TALENT, Permission.SEE_TALENT_FAREWELL));
        account("t-watcher2", EnumSet.of(Permission.SEE_TALENT, Permission.SEE_TALENT_FAREWELL));
        MockMvc watcher = as("t-watcher"), second = as("t-watcher2");
        long v = position("Orion Data Platform", "Leaver"), id = add("Dina Dune", v), backup = add("Tarek Tide", v);
        call(lead, post(c(id, "/decision/accept/" + v)), null, 200);
        call(lead, put(c(id, "/decision/more/" + v)), Map.of("open", true), 200);
        vanishTime("23:59");
        hire(id, clock.today().toString());
        account("t-between", EnumSet.of(Permission.SEE_TALENT, Permission.SEE_TALENT_FAREWELL));
        assertThat(at(watcher, v).get("joining").get("gone").asBoolean()).isFalse();   // the day came, the time not yet
        assertThat(farewells(watcher)).doesNotContain(v);
        vanishTime("00:00");
        assertThat(farewells(watcher)).contains(v);
        // a page left open: nobody goes on a position that has left, the exception or not
        call(recruiter, post(c(add("Late Lark"), "/positions")), Map.of("vacancyIds", List.of(v)), 422);
        assertThat(at(watcher, v).get("joining").get("gone").asBoolean()).isTrue();
        assertThat(find(watcher, id).get("fullName").asText()).isEqualTo("Dina Dune");
        // without the permission: simply gone
        assertThat(at(viewer, v)).isNull();
        assertThat(find(viewer, id)).isNull();
        assertThat(on(viewer, backup)).isEmpty();
        call(viewer, get(c(id, "/history")), null, 404);
        // once each
        call(watcher, post("/api/talent/farewells/seen"), Map.of("vacancyIds", List.of(v, 999999)), 200);
        call(watcher, post("/api/talent/farewells/seen"), Map.of("vacancyIds", List.of(v)), 200);
        assertThat(farewells(watcher)).doesNotContain(v);
        assertThat(at(watcher, v)).isNull();
        assertThat(farewells(second)).contains(v);
        call(outsider, post("/api/talent/farewells/seen"), Map.of("vacancyIds", List.of(v)), 403);
        assertThat(Permission.seeEverything()).doesNotContain(Permission.SEE_TALENT_FAREWELL);
        // an account made after the hiring, but before the joining day, saw the globe: it sees the farewell too
        jdbc.update("UPDATE talent_applications SET hired_at = DATEADD('DAY', -3, hired_at) WHERE vacancy_id = ?", v);
        jdbc.update("UPDATE app_users SET created_at = DATEADD('DAY', -2, created_at) WHERE username = 't-between'");
        assertThat(farewells(as("t-between"))).contains(v);
        // an account made later isn't told about it
        account("t-newcomer", EnumSet.of(Permission.SEE_TALENT, Permission.SEE_TALENT_FAREWELL));
        assertThat(farewells(as("t-newcomer"))).doesNotContain(v);
    }

    @Test
    void theDayPassedButNotOnboarded() throws Exception {
        long v = position("Orion Data Platform", "Late form"), id = add("Hana Haze", v);
        call(lead, post(c(id, "/decision/accept/" + v)), null, 200);
        joining(id, v, clock.today().minusDays(2).toString());
        assertThat(at(viewer, v).get("joining").get("vanishIn").asLong()).isNegative();
        assertThat(at(viewer, v).get("joining").get("gone").asBoolean()).isFalse();
        // undone: nothing of it is left
        call(lead, post(c(id, "/decision/undo-accept/" + v)), null, 200);
        assertThat(at(viewer, v).get("joining").isNull()).isTrue();
        call(lead, post(c(id, "/decision/accept/" + v)), null, 200);
        assertThat(at(viewer, v).get("joining").get("date").isNull()).isTrue();
    }

    @Test
    void theirPoLineFollowsTheDateAndTheOthersKeepThePositionWhenTheyDrop() throws Exception {
        long v = 0;
        for (JsonNode x : call(admin, get("/api/vacancies").param("status", "OPEN"), null, 200)) if ("EMP-1003".equals(x.path("vacatedByEmployeeId").asText())) v = x.get("id").asLong();
        long id = add("Mona Moss", v), backup = add("Ziad Zen", v);
        call(lead, post(c(id, "/decision/accept/" + v)), null, 200);
        String a = clock.today().plusDays(10).toString(), b = clock.today().plusDays(15).toString();
        long e = hire(id, a);
        String start = "SELECT CAST(start_date AS VARCHAR) FROM po_assignments WHERE employee_id = ?", count = "SELECT COUNT(*) FROM po_assignments WHERE employee_id = ?";
        assertThat(jdbc.queryForObject(start, String.class, e)).isEqualTo(a);
        Object line = jdbc.queryForObject("SELECT line_item_id FROM po_assignments WHERE employee_id = ?", Object.class, e), rate = jdbc.queryForObject("SELECT monthly_rate FROM po_assignments WHERE employee_id = ?", Object.class, e);
        joining(id, v, b);
        assertThat(jdbc.queryForObject(start, String.class, e)).isEqualTo(b);
        joining(id, v, null);
        assertThat(jdbc.queryForObject(count, Integer.class, e)).isZero();
        joining(id, v, a);
        assertThat(jdbc.queryForObject(start, String.class, e)).isEqualTo(a);
        assertThat(jdbc.queryForObject("SELECT line_item_id FROM po_assignments WHERE employee_id = ?", Object.class, e)).isEqualTo(line);
        assertThat(jdbc.queryForObject("SELECT monthly_rate FROM po_assignments WHERE employee_id = ?", Object.class, e)).isEqualTo(rate);
        // the offer is turned down: open again, with whoever else was there
        long again = call(admin, post("/api/employees/" + e + "/drop"), Map.of("reason", "Another offer"), 200).get("vacancyCreated").get("id").asLong();
        assertThat(at(viewer, v)).isNull();
        assertThat(farewells(admin)).doesNotContain(v);
        assertThat(on(viewer, backup)).containsEntry(again, "IN");
        call(lead, post(c(backup, "/decision/accept/" + again)), null, 200);
    }
}
