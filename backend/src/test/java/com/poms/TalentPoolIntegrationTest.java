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
        "spring.datasource.url=jdbc:h2:mem:poms-talent;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class TalentPoolIntegrationTest {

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

    @Test
    void eachPermissionAllowsItsOwnPartOnly() throws Exception {
        long v = position("Orion Data Platform", "Backend Developer");
        call(outsider, get("/api/talent"), null, 403);
        call(viewer, get("/api/talent"), null, 200);
        call(viewer, post("/api/talent/candidates"), person("No Way", v), 403);
        long id = add("Lina Marble", v);
        assertThat(find(viewer, id).get("email").isNull()).isTrue();          // contact details only for those who add, or see them anyway
        assertThat(find(recruiter, id).get("email").asText()).contains("@example.test");
        call(viewer, post(c(id, "/positions")), Map.of("vacancyIds", List.of(v)), 403);
        for (String d : List.of("/decision/accept/" + v, "/decision/undo-accept/" + v, "/decision/discard")) call(recruiter, post(c(id, d)), null, 403);
        call(recruiter, post(c(id, "/decision/reject")), Map.of("vacancyIds", List.of(v)), 403);
        call(recruiter, delete(c(id, "")), null, 403);
        // rejected: a recruiter can't bring them back on the same position
        call(lead, post(c(id, "/decision/reject")), Map.of("vacancyIds", List.of(v), "reason", "Skills don't match", "then", "PIPELINE", "title", "Backend Developer"), 200);
        assertThat(on(viewer, id)).containsEntry(v, "REJECTED");
        assertThat(find(viewer, id).get("pipelineTitle").asText()).isEqualTo("Backend Developer");
        call(recruiter, post(c(id, "/positions")), Map.of("vacancyIds", List.of(v)), 422);
        call(lead, post(c(id, "/positions")), Map.of("vacancyIds", List.of(v)), 200);
        // the history names no one, and is only for those who see the section
        String log = call(lead, get("/api/audit"), null, 200).toString();
        assertThat(log).contains("TALENT_REJECTED").doesNotContain("Lina Marble");
        assertThat(call(outsider, get("/api/audit"), null, 200).toString()).doesNotContain("TALENT_");
        call(outsider, get("/api/talent/hire/" + id), null, 403);
    }

    @Test
    void acceptingTakesThemOffTheOthersAndUndoingBringsExactlyThoseBack() throws Exception {
        long a = position("Orion Data Platform", "A"), b = position("Orion Data Platform", "B"), x = position("Orion Data Platform", "C"), y = position("Orion Data Platform", "D");
        long id = add("Omar Pebble", a, b, x, y), backup = add("Sara Comet", a);
        call(recruiter, post(c(id, "/positions/remove")), Map.of("vacancyIds", List.of(x)), 200);
        call(lead, post(c(id, "/decision/reject")), Map.of("vacancyIds", List.of(y), "then", "DISCARD"), 200);
        assertThat(find(lead, id).get("discardedDaysLeft").isNull()).isTrue();   // still on two others: nothing else happens to them
        call(lead, post(c(id, "/decision/accept/" + a)), null, 200);
        assertThat(on(lead, id)).containsEntry(a, "ACCEPTED").containsEntry(y, "REJECTED").doesNotContainKeys(b, x);
        assertThat(on(lead, backup)).containsEntry(a, "IN");
        call(lead, post(c(backup, "/decision/accept/" + a)), null, 422);   // one per position
        call(recruiter, post(c(id, "/positions")), Map.of("vacancyIds", List.of(b)), 422);
        call(lead, post(c(id, "/decision/undo-accept/" + a)), null, 200);
        assertThat(on(lead, id)).containsEntry(a, "IN").containsEntry(b, "IN").containsEntry(y, "REJECTED").doesNotContainKey(x);
        // on hold: nobody can be accepted
        call(admin, post("/api/vacancies/" + b + "/hold"), Map.of("reason", "paused"), 200);
        call(lead, post(c(id, "/decision/accept/" + b)), null, 422);
    }

    @Test
    void mandatoryAssessmentsAreAskedForOnlyWhenSwitchedOn() throws Exception {
        long v = position("Orion Data Platform", "Mandatory");
        long id = add("Tarek Lantern", v);
        com.fasterxml.jackson.databind.node.ObjectNode s = (com.fasterxml.jackson.databind.node.ObjectNode) call(admin, get("/api/settings"), null, 200);
        assertThat(s.get("talentMandatory").asBoolean()).isFalse();
        assertThat(s.get("talentPositionDays").asInt()).isEqualTo(30);
        assertThat(s.get("talentCandidateDays").asInt()).isEqualTo(7);
        s.put("talentMandatory", true);
        call(admin, put("/api/settings"), s, 200);
        try {
            call(lead, post(c(id, "/decision/accept/" + v)), null, 422);
            call(recruiter, post("/api/talent/candidates"), person("Nobody", v), 422);
            Map<String, Object> p = person("Tarek Lantern");
            p.put("tech", Map.of("result", "PASSED", "score", 4)); p.put("hr", Map.of("result", "FAILED", "score", 2));
            call(recruiter, put(c(id, "")), p, 200);
            call(lead, post(c(id, "/decision/accept/" + v)), null, 422);   // added, but not passed
            p.put("hr", Map.of("result", "PASSED", "score", 3));
            call(recruiter, put(c(id, "")), p, 200);
            call(lead, post(c(id, "/decision/accept/" + v)), null, 200);
        } finally { s.put("talentMandatory", false); call(admin, put("/api/settings"), s, 200); }
        s.put("talentPositionDays", 0);
        call(admin, put("/api/settings"), s, 400);
        s.remove(List.of("talentPositionDays", "talentCandidateDays", "talentMandatory"));   // an older page that doesn't send them
        assertThat(call(admin, put("/api/settings"), s, 200).get("talentPositionDays").asInt()).isEqualTo(30);
    }

    @Test
    void hiredThroughTheFormWithTheirCvPictureAndLinkedin() throws Exception {
        long v = position("Orion Data Platform", "Hired here"), other = position("Orion Data Platform", "Other");
        Map<String, Object> p = person("Mona Breeze", v, other);
        p.put("linkedin", "linkedin.com/in/mona-breeze?trk=x");
        long id = call(recruiter, post("/api/talent/candidates"), p, 201).get("id").asLong(), backup = add("Basel Orbit", v);
        call(recruiter, multipart(c(id, "/files")).file(new MockMultipartFile("file", "Mona CV.pdf", "application/pdf", "%PDF-1.4 test".getBytes())).param("purpose", "CV"), null, 200);
        call(recruiter, multipart(c(id, "/picture")).file(new MockMultipartFile("file", "p.png", "image/png", square())), null, 200);
        call(hirer, get("/api/talent/hire/" + id), null, 422);   // not accepted yet
        call(lead, post(c(id, "/decision/accept/" + v)), null, 200);
        JsonNode pre = call(hirer, get("/api/talent/hire/" + id), null, 200);
        assertThat(pre.get("cvFileName").asText()).isEqualTo("Mona CV.pdf");
        Map<String, Object> wrong = hireBody(pre, clock.today().toString(), false);
        wrong.put("vacancyId", other);
        call(hirer, post("/api/employees"), wrong, 422);
        JsonNode e = call(hirer, post("/api/employees"), hireBody(pre, clock.today().toString(), false), 201);
        long pk = e.get("id").asLong();
        assertThat(e.get("linkedin").asText()).isEqualTo("https://www.linkedin.com/in/mona-breeze");
        assertThat(e.get("pictureAt").isNull()).isFalse();
        call(hirer, get("/api/employees/" + pk + "/picture").accept("image/jpeg"), null, 200, true);
        assertThat(call(admin, get("/api/employees/" + pk + "/attachments"), null, 200).get(0).get("cv").asBoolean()).isTrue();
        assertThat(find(lead, id)).isNull();
        // the position is filled: the other candidate waits in the pipeline, on nothing
        assertThat(on(lead, backup)).isEmpty();
        // the employee was a mistake: the position opens again and both are where they were
        jdbc.update("DELETE FROM po_assignments WHERE employee_id = ?", pk);
        call(admin, delete("/api/employees/" + pk), null, 204);
        assertThat(on(lead, id)).containsEntry(v, "ACCEPTED");
        assertThat(on(lead, backup)).containsEntry(v, "IN");
    }

    private void call(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected, boolean bytes) throws Exception {
        assertThat(mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsByteArray()).isNotEmpty();
    }

    @Test
    void hiredBeforeTheDateIsKnownAndOnAPoLine() throws Exception {
        long v = position("Orion Data Platform", "Date later"), id = add("Yousef Quill", v);
        call(lead, post(c(id, "/decision/accept/" + v)), null, 200);
        call(hirer, post("/api/employees"), hireBody(call(hirer, get("/api/talent/hire/" + id), null, 200), null, true), 201);
        assertThat(find(lead, id).get("hired").asBoolean()).isTrue();   // stays in the pool until they join
        // a replacement on a PO line (demo data: Priya's), once with a start inside the PO and once after it ends
        long onPo = 0;
        for (JsonNode x : call(admin, get("/api/vacancies").param("status", "OPEN"), null, 200)) if ("EMP-1003".equals(x.path("vacatedByEmployeeId").asText())) onPo = x.get("id").asLong();
        long r = add("Hana Ripple", onPo);
        call(lead, post(c(r, "/decision/accept/" + onPo)), null, 200);
        JsonNode pre = call(hirer, get("/api/talent/hire/" + r), null, 200);
        JsonNode e = call(hirer, post("/api/employees"), hireBody(pre, clock.today().plusYears(4).toString(), false), 201);
        assertThat(e.get("status").asText()).isNotBlank();
        assertThat(find(lead, r).get("hired").asBoolean()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM vacant_positions WHERE id = ?", String.class, onPo)).isEqualTo("FILLED");
    }

    private JsonNode board(String list, long id) throws Exception {
        for (JsonNode x : call(admin, get("/api/talent"), null, 200).get(list)) if (x.get("id").asLong() == id) return x;
        return null;
    }

    @Test
    void theLevelGoesFromThePositionToWhoeverFillsIt() throws Exception {
        long junior = position("Orion Data Platform", "Jr. Data Analyst"), none = position("Orion Data Platform", "Data Steward"), both = position("Orion Data Platform", "Junior / Senior Tester");
        assertThat(board("positions", junior).get("seniority").asText()).isEqualTo("Junior");
        assertThat(board("positions", none).get("seniority").isNull()).isTrue();
        assertThat(board("positions", both).get("seniority").isNull()).isTrue();
        // chosen on the position: wins over the title; empty goes back to it; not sent leaves it
        Map<String, Object> edit = new HashMap<>(Map.of("role", "Jr. Data Analyst", "seniority", "Lead"));
        assertThat(call(admin, put("/api/vacancies/" + junior), edit, 200).get("seniority").asText()).isEqualTo("Lead");
        edit.remove("seniority");
        assertThat(call(admin, put("/api/vacancies/" + junior), edit, 200).get("seniority").asText()).isEqualTo("Lead");
        edit.put("seniority", "");
        assertThat(call(admin, put("/api/vacancies/" + junior), edit, 200).get("seniority").asText()).isEqualTo("Junior");
        // the word taken out of the title, with the level kept
        edit.put("role", "Data Analyst"); edit.put("seniority", "Junior");
        assertThat(call(admin, put("/api/vacancies/" + junior), edit, 200).get("seniority").asText()).isEqualTo("Junior");
        // a replacement asks for the level of the person who left
        for (JsonNode x : call(admin, get("/api/vacancies"), null, 200)) if ("EMP-1003".equals(x.path("vacatedByEmployeeId").asText())) {
            jdbc.update("UPDATE employees SET seniority = 'Principal' WHERE employee_id = 'EMP-1003'");
            jdbc.update("UPDATE vacant_positions SET job_role = 'Data Engineer' WHERE id = ?", x.get("id").asLong());
        }
        assertThat(java.util.stream.StreamSupport.stream(call(admin, get("/api/vacancies"), null, 200).spliterator(), false)
                .filter(x -> "EMP-1003".equals(x.path("vacatedByEmployeeId").asText())).map(x -> x.get("seniority").asText())).contains("Principal");

        // nothing said about the candidate: the position's level, on the form and when it is left out
        long a = add("Lina Meadow", junior);
        assertThat(board("candidates", a).get("seniority").isNull()).isTrue();
        call(lead, post(c(a, "/decision/accept/" + junior)), null, 200);
        JsonNode pre = call(hirer, get("/api/talent/hire/" + a), null, 200);
        assertThat(pre.get("seniority").asText()).isEqualTo("Junior");
        Map<String, Object> b = hireBody(pre, null, true);
        b.remove("extra");
        JsonNode e = call(hirer, post("/api/employees"), b, 201);
        assertThat(e.get("seniority").asText()).isEqualTo("Junior");
        assertThat(e.get("status").asText()).isEqualTo("WAITING_TO_JOIN");

        // neither has one: it must be given. Their own level wins over the position's
        long d = add("Omnia Fields", none);
        call(lead, post(c(d, "/decision/accept/" + none)), null, 200);
        b = hireBody(call(hirer, get("/api/talent/hire/" + d), null, 200), null, true);
        b.remove("extra");
        assertThat(call(hirer, post("/api/employees"), b, 422).get("fieldErrors").has("seniority")).isTrue();
        Map<String, Object> p = person("Omnia Fields");
        p.put("email", "omnia-own@example.test"); p.put("seniority", "Senior"); p.put("linkedin", "linkedin.com/in/omnia-fields");
        call(recruiter, put(c(d, "")), p, 200);
        pre = call(hirer, get("/api/talent/hire/" + d), null, 200);
        assertThat(pre.get("seniority").asText()).isEqualTo("Senior");
        // the LinkedIn profile on the form counts: a wrong one is refused, an emptied one stays empty
        b = hireBody(pre, null, true);
        b.put("linkedin", "https://example.com/omnia");
        assertThat(call(hirer, post("/api/employees"), b, 422).get("fieldErrors").has("linkedin")).isTrue();
        b.put("linkedin", "");
        e = call(hirer, post("/api/employees"), b, 201);
        assertThat(e.get("seniority").asText()).isEqualTo("Senior");
        assertThat(e.get("linkedin").isNull()).isTrue();
    }

    @Test
    void fillingAPositionOnAPoLineNeedsALevelAndKeepsLinkedin() throws Exception {
        long line = 0; String project = null;
        for (JsonNode o : call(admin, get("/api/allocation-options"), null, 200)) if (line == 0 && "LINE_ITEM".equals(o.get("type").asText()) && o.get("availableSlots").asLong() > 0) { line = o.get("lineItemId").asLong(); project = o.get("projectName").asText(); }
        long v = call(admin, post("/api/vacancies"), Map.of("projectId", project(project), "role", "Release Manager", "lineItemId", line, "allowDuplicate", true), 201).get("id").asLong();
        Map<String, Object> b = new HashMap<>(Map.of("autoGenerateId", true, "fullName", "Tarek Harbour", "role", "Release Manager", "vacancyId", v, "hireDatePending", true, "linkedin", "linkedin.com/in/tarek-harbour/"));
        assertThat(call(admin, post("/api/employees"), b, 422).get("fieldErrors").has("seniority")).isTrue();
        b.put("extra", Map.of("seniority", "Mid"));
        JsonNode e = call(admin, post("/api/employees"), b, 201);
        assertThat(e.get("seniority").asText()).isEqualTo("Mid");
        assertThat(e.get("linkedin").asText()).isEqualTo("https://www.linkedin.com/in/tarek-harbour");
        assertThat(e.get("status").asText()).isEqualTo("WAITING_TO_JOIN");
    }

    @Test
    void aPositionDeletedOrCancelledLeavesNobodyBehind() throws Exception {
        long gone = position("Orion Data Platform", "Gone"), cancelled = position("Orion Data Platform", "Cancelled");
        long a = add("Karim Maple", gone), b = add("Dina Sparrow", cancelled);
        call(lead, post(c(a, "/decision/accept/" + gone)), null, 200);
        call(admin, delete("/api/vacancies/" + gone), null, 204);
        call(admin, post("/api/vacancies/" + cancelled + "/cancel"), Map.of("reason", "no budget"), 200);
        assertThat(on(lead, a)).isEmpty();
        assertThat(on(lead, b)).isEmpty();
        long next = position("Orion Data Platform", "Next");
        for (long id : List.of(a, b)) call(recruiter, post(c(id, "/positions")), Map.of("vacancyIds", List.of(next)), 200);
        call(lead, post(c(b, "/decision/accept/" + next)), null, 200);
    }

    @Test
    void discardedPeopleAreDeletedAfterThirtyRealDaysNotSimulatedOnes() throws Exception {
        long v = position("Orion Data Platform", "Discards"), id = add("Reem Coral", v), kept = add("Sami Drift", v);
        call(lead, post(c(id, "/decision/discard")), null, 422);   // still in the running
        call(lead, delete(c(id, "")), null, 422);
        for (long x : List.of(id, kept)) call(lead, post(c(x, "/decision/reject")), Map.of("vacancyIds", List.of(v), "then", "DISCARD"), 200);
        assertThat(find(lead, id).get("discardedDaysLeft").asInt()).isEqualTo(30);
        Map<String, Object> again = person("Reem Again", v);
        again.put("email", jdbc.queryForObject("SELECT email FROM talent_candidates WHERE id = ?", String.class, id));
        assertThat(call(recruiter, post("/api/talent/candidates"), again, 409).toString()).contains("Restore them");
        TestDate.set(clock, LocalDate.now().plusDays(60));
        talent.purgeDiscarded();
        TestDate.reset(clock);
        assertThat(find(lead, id)).isNotNull();
        call(recruiter, post(c(kept, "/restore")), null, 200);
        jdbc.update("UPDATE talent_candidates SET discarded_at = ? WHERE id = ?", Timestamp.from(Instant.now().minus(31, ChronoUnit.DAYS)), id);
        talent.purgeDiscarded();
        assertThat(find(lead, id)).isNull();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM talent_applications WHERE candidate_id = ?", Integer.class, id)).isZero();
        assertThat(find(lead, kept)).isNotNull();
        // undoing a rejection also undoes the discard that came with it
        call(lead, post(c(kept, "/decision/undo-reject")), Map.of("vacancyIds", List.of(v)), 200);
        assertThat(on(lead, kept)).containsEntry(v, "IN");
    }

    @Test
    void positionsOfAHiddenClientStayHiddenButStillCount() throws Exception {
        long secret = position("Helios ERP Migration", "Secret role"), seen = position("Orion Data Platform", "Seen role");
        long only = add("Adam Willow", secret), both = add("Farah Dune", secret, seen);
        long client = jdbc.queryForObject("SELECT client_id FROM projects WHERE name = 'Helios ERP Migration'", Long.class);
        call(admin, put("/api/clients/" + client + "/access"), Map.of("restricted", true, "userIds", List.of()), 200);
        try {
            String board = call(lead, get("/api/talent"), null, 200).toString();
            assertThat(board).doesNotContain("Secret role").doesNotContain("Helios").doesNotContain("Adam Willow").contains("Farah Dune");
            call(lead, get(c(only, "/history")), null, 404);
            call(lead, post(c(both, "/positions")), Map.of("vacancyIds", List.of(secret)), 404);
            call(lead, post(c(both, "/decision/accept/" + secret)), null, 404);
            call(lead, post(c(both, "/decision/accept/" + seen)), null, 200);
            assertThat(on(admin, both)).doesNotContainKey(secret);        // accepted: off the hidden one as well
            call(lead, post(c(both, "/decision/undo-accept/" + seen)), null, 200);
            assertThat(on(admin, both)).containsEntry(secret, "IN");
            call(admin, post(c(both, "/decision/accept/" + secret)), null, 200);
            assertThat(find(lead, both)).isNull();                         // taken where they can't see it: not shown as free
        } finally { call(admin, put("/api/clients/" + client + "/access"), Map.of("restricted", false), 200); }
    }

    @Test
    void filesAndAddressesAreChecked() throws Exception {
        long v = position("Orion Data Platform", "Checks"), id = add("Nadia Fern", v);
        MockMultipartFile fake = new MockMultipartFile("file", "cv.pdf", "application/pdf", "<script>alert(1)</script>".getBytes());
        call(recruiter, multipart(c(id, "/files")).file(fake).param("purpose", "TECH"), null, 422);
        String eml = "From: panel@example.test\nTo: hr@example.test\nSubject: Interview feedback\nDate: Mon, 1 Jun 2026 10:00:00 +0000\n\nWent well.";
        call(recruiter, multipart(c(id, "/files")).file(new MockMultipartFile("file", "feedback.eml", "message/rfc822", eml.getBytes())).param("purpose", "HR"), null, 200);
        long f = find(viewer, id).get("files").get(0).get("id").asLong();
        assertThat(call(viewer, get(c(id, "/files/" + f + "/email")), null, 200).get("subject").asText()).isEqualTo("Interview feedback");
        call(viewer, get(c(add("Someone Else", v), "/files/" + f + "/file")), null, 404);   // only through its own candidate
        for (String bad : List.of("javascript:alert(1)", "https://evil.example/linkedin.com/in/x", "https://linkedin.com.evil.example/in/x", "linkedin.com/company/x")) {
            Map<String, Object> p = person("Bad Link", v);
            p.put("linkedin", bad);
            call(recruiter, post("/api/talent/candidates"), p, 422);
        }
    }

    @Test
    void keptForLaterWithoutAnyOpenPosition() throws Exception {
        Map<String, Object> p = person("Later Lagoon");
        p.put("pipelineTitle", "Data Engineer"); p.put("availableFrom", "2027-03-01");
        long id = call(recruiter, post("/api/talent/candidates"), p, 201).get("id").asLong();
        JsonNode c = find(viewer, id);
        assertThat(c.get("applications")).isEmpty();
        assertThat(c.get("pipelineTitle").asText()).isEqualTo("Data Engineer");
        assertThat(c.get("availableFrom").asText()).isEqualTo("2027-03-01");
        // no title given: their job title without the level
        long own = add("Own Title");
        assertThat(find(viewer, own).get("pipelineTitle").asText()).isEqualTo("Backend Developer");
        // used later
        long v = position("Orion Data Platform", "Data Engineer");
        call(recruiter, post(c(id, "/positions")), Map.of("vacancyIds", List.of(v)), 200);
        assertThat(on(viewer, id)).containsEntry(v, "IN");
        call(viewer, post("/api/talent/candidates"), person("No Way"), 403);
    }

    @Test
    void expectedSalaryBudgetAndClientStatus() throws Exception {
        long v = call(admin, post("/api/vacancies"), Map.of("projectId", project("Orion Data Platform"), "role", "Paid role", "team", "Payments", "positionBudget", 40000), 201).get("id").asLong();
        Map<String, Object> p = person("Pricey Pearl", v);
        p.put("expectedSalary", -5);
        call(recruiter, post("/api/talent/candidates"), p, 400);
        p.put("expectedSalary", 52000.50);
        long id = call(recruiter, post("/api/talent/candidates"), p, 201).get("id").asLong();
        assertThat(find(recruiter, id).get("expectedSalary").decimalValue()).isEqualByComparingTo("52000.50");
        assertThat(find(admin, id).get("expectedSalary").decimalValue()).isEqualByComparingTo("52000.50");
        assertThat(find(viewer, id).get("expectedSalary").isNull()).isTrue();
        for (MockMvc who : List.of(admin, recruiter)) for (JsonNode x : call(who, get("/api/talent"), null, 200).get("positions")) if (x.get("id").asLong() == v) {
            assertThat(x.get("team").asText()).isEqualTo("Payments");
            assertThat(x.get("budget").isNull()).isEqualTo(who == recruiter);   // the budget only for who may see budgets
        }
        // where the client stands: per position, kept in the history without a name
        call(viewer, put(c(id, "/positions/" + v + "/client-status")), Map.of("status", "Sent to the client"), 403);
        call(recruiter, put(c(id, "/positions/" + v + "/client-status")), Map.of("status", "x".repeat(61)), 400);
        call(recruiter, put(c(id, "/positions/" + v + "/client-status")), Map.of("status", "Client interview"), 200);
        assertThat(find(viewer, id).get("applications").get(0).get("clientStatus").asText()).isEqualTo("Client interview");
        // since when they are on the position, and until when that is counted
        assertThat(find(viewer, id).get("applications").get(0).get("assignedOn").asText()).isEqualTo(java.time.LocalDate.now().toString());
        assertThat(find(viewer, id).get("applications").get(0).get("until").isNull()).isFalse();
        // hired: it becomes their salary, also when whoever hires may not see salaries
        account("t-hirer-blind", EnumSet.of(Permission.SEE_TALENT, Permission.EMPLOYEES_FILL, Permission.HIRE_WITHOUT_PO));
        call(lead, post(c(id, "/decision/accept/" + v)), null, 200);
        MockMvc blind = as("t-hirer-blind");
        assertThat(call(hirer, get("/api/talent/hire/" + id), null, 200).get("expectedSalary").decimalValue()).isEqualByComparingTo("52000.50");
        JsonNode pre = call(blind, get("/api/talent/hire/" + id), null, 200);
        assertThat(pre.get("expectedSalary").isNull()).isTrue();
        Map<String, Object> b = hireBody(call(hirer, get("/api/talent/hire/" + id), null, 200), clock.today().toString(), false);
        long e = call(blind, post("/api/employees"), b, 201).get("id").asLong();
        assertThat(call(admin, get("/api/employees/" + e), null, 200).get("monthlySalary").decimalValue()).isEqualByComparingTo("52000.50");
    }

    @Test
    void addedByMistake() throws Exception {
        long a = position("Orion Data Platform", "Mistake A"), b = position("Orion Data Platform", "Mistake B");
        String gone = "/added-by-mistake";
        long id = add("Oops Opal", a, b);
        assertThat(find(recruiter, id).get("addedByMe").asBoolean()).isTrue();
        assertThat(find(lead, id).get("addedByMe").asBoolean()).isFalse();
        call(viewer, post(c(id, gone)), null, 403);
        call(recruiter, post(c(id, gone)), null, 200);
        assertThat(find(recruiter, id).get("discardedDaysLeft").isNull()).isFalse();
        assertThat(on(recruiter, id)).isEmpty();
        // undone: back on both
        call(recruiter, post(c(id, "/restore")), null, 200);
        call(recruiter, post(c(id, "/positions")), Map.of("vacancyIds", List.of(a, b), "undo", true), 200);
        assertThat(on(recruiter, id)).containsEntry(a, "IN").containsEntry(b, "IN");
        // once somebody decided, or when somebody else added them, it takes the permission to decide
        call(lead, post(c(id, "/decision/reject")), Map.of("vacancyIds", List.of(a)), 200);
        call(recruiter, post(c(id, gone)), null, 422);
        assertThat(on(recruiter, id)).containsEntry(b, "IN");
        long theirs = call(lead, post("/api/talent/candidates"), person("Lead Lily", a), 201).get("id").asLong();
        call(recruiter, post(c(theirs, gone)), null, 422);
        call(lead, post(c(id, "/decision/accept/" + b)), null, 200);
        call(lead, post(c(id, gone)), null, 422);   // accepted: undo that first
        call(lead, post(c(theirs, gone)), null, 200);
    }

    @Test
    void theCandidateTableAsExcel() throws Exception {
        Map<String, Object> t = Map.of("name", "Candidates", "columns", List.of("Candidate", "Years"),
                "groups", List.of(Map.of("title", "Orion", "rows", List.of(List.of("=1+1", 6), java.util.Arrays.asList("Two", null))), Map.of("title", "Lyra", "rows", List.of(List.of("Three")))));
        call(outsider, post("/api/exports/table"), t, 403);
        byte[] f = admin.perform(post("/api/exports/table").contentType("application/json").content(json.writeValueAsString(t))).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (var wb = new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(f))) {
            List<String> all = new java.util.ArrayList<>();
            for (var r : wb.getSheetAt(0)) for (var x : r) { assertThat(x.getCellType()).isNotEqualTo(org.apache.poi.ss.usermodel.CellType.FORMULA); all.add(x.toString()); }
            assertThat(all).contains("Orion", "Lyra", "Candidate", "Years", "=1+1", "6.0", "Two", "Three");
        }
        call(admin, post("/api/exports/table"), Map.of("name", "x", "columns", List.of(), "groups", List.of()), 400);
    }

    @Test
    void anEmployeesPictureAndLinkedin() throws Exception {
        long pk = 0, other = 0;
        for (JsonNode e : call(admin, get("/api/employees"), null, 200)) { if (e.get("employeeId").asText().equals("EMP-1006")) pk = e.get("id").asLong(); if (e.get("employeeId").asText().equals("EMP-1008")) other = e.get("id").asLong(); }
        call(outsider, put("/api/employees/" + pk + "/linkedin"), Map.of("linkedin", "linkedin.com/in/x-y"), 403);
        call(outsider, multipart("/api/employees/" + pk + "/picture").file(new MockMultipartFile("file", "p.png", "image/png", square())), null, 403);
        call(admin, put("/api/employees/" + pk + "/linkedin"), Map.of("linkedin", "https://eg.linkedin.com/in/michael-brown/"), 200);
        call(admin, multipart("/api/employees/" + pk + "/picture").file(new MockMultipartFile("file", "p.png", "image/png", square())), null, 200);
        assertThat(call(outsider, get("/api/employees/" + pk), null, 200).get("linkedin").asText()).isEqualTo("https://www.linkedin.com/in/michael-brown");
        assertThat(call(admin, get("/api/employees/" + pk + "/linkedin-in-cv"), null, 200).get("linkedin").isNull()).isTrue();
        // somebody who may not see employees gets neither
        call(viewer, get("/api/employees/" + pk + "/picture"), null, 403);
        JsonNode hidden = call(viewer, get("/api/employees/" + pk), null, 200);
        assertThat(hidden.get("linkedin").isNull()).isTrue();
        assertThat(hidden.get("pictureAt").isNull()).isTrue();
        // merged: both go to the record that is kept
        call(admin, post("/api/employees/merge"), Map.of("keepId", other, "removeId", pk), 200);
        JsonNode kept = call(admin, get("/api/employees/" + other), null, 200);
        assertThat(kept.get("linkedin").asText()).endsWith("/michael-brown");
        call(admin, get("/api/employees/" + other + "/picture"), null, 200, true);
        call(admin, delete("/api/employees/" + other + "/picture"), null, 200);
        call(admin, get("/api/employees/" + other + "/picture"), null, 404);
    }

    @Test
    void savedTablesArePrivateUntilSharedAndEachPersonHasTheirOwnFirstOne() throws Exception {
        String mine = "/api/talent/tables";
        call(outsider, get(mine), null, 403);
        long me = call(viewer, post(mine), table("Weekly", false), 201).get("id").asLong();
        call(viewer, post(mine), table("weekly", false), 409);
        call(viewer, put(mine + "/first"), Map.of("id", me), 200);
        assertThat(saved(viewer, me).get("first").asBoolean()).isTrue();
        // private: nobody else sees, changes, starts with or deletes it
        assertThat(saved(lead, me)).isNull();
        call(lead, put(mine + "/" + me), table("Taken", false), 404);
        call(lead, put(mine + "/first"), Map.of("id", me), 404);
        call(admin, delete(mine + "/" + me), null, 404);
        // with one person: only they see it, and still can't change it
        long leadId = person(viewer, "t-lead");
        call(viewer, put(mine + "/" + me), table("Weekly", false, leadId), 200);
        assertThat(saved(lead, me).get("mine").asBoolean()).isFalse();
        assertThat(saved(lead, me).get("people")).isEmpty();
        assertThat(saved(recruiter, me)).isNull();
        call(lead, delete(mine + "/" + me), null, 404);
        call(lead, put(mine + "/first"), Map.of("id", me), 200);
        assertThat(saved(lead, me).get("first").asBoolean()).isTrue();
        assertThat(saved(viewer, me).get("first").asBoolean()).isTrue();
        // not with someone who has no Talent Pool
        long out = users.findByUsername("t-outsider").orElseThrow().getId();
        for (JsonNode p : call(viewer, get(mine), null, 200).get("people")) assertThat(p.get("id").asLong()).isNotEqualTo(out);
        call(viewer, put(mine + "/" + me), table("Weekly", false, out), 422);
        // with everyone; then private again, and gone from the others
        call(viewer, put(mine + "/" + me), table("Weekly", true), 200);
        assertThat(saved(recruiter, me).get("everyone").asBoolean()).isTrue();
        call(viewer, put(mine + "/" + me), table("Weekly", false), 200);
        assertThat(saved(lead, me)).isNull();
        call(viewer, put(mine + "/first"), java.util.Collections.singletonMap("id", null), 200);
        assertThat(saved(viewer, me).get("first").asBoolean()).isFalse();
        call(viewer, delete(mine + "/" + me), null, 204);
        assertThat(saved(viewer, me)).isNull();
    }

    private static Map<String, Object> table(String name, boolean everyone, Long... people) {
        return Map.of("name", name, "setup", "{\"cols\":[\"name\"]}", "everyone", everyone, "people", List.of(people));
    }
    private JsonNode saved(MockMvc who, long id) throws Exception {
        for (JsonNode t : call(who, get("/api/talent/tables"), null, 200).get("tables")) if (t.get("id").asLong() == id) return t;
        return null;
    }
    private long person(MockMvc who, String username) throws Exception {
        long id = users.findByUsername(username).orElseThrow().getId();
        for (JsonNode p : call(who, get("/api/talent/tables"), null, 200).get("people")) if (p.get("id").asLong() == id) return id;
        throw new AssertionError(username + " can't be chosen");
    }

    private static byte[] square() throws Exception {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(200, 200, BufferedImage.TYPE_INT_RGB), "png", o);
        return o.toByteArray();
    }
}
