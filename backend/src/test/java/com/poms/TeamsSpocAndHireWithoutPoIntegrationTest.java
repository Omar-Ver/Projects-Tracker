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

import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Teams on positions and people, a SPOC on the project itself, and onboarding onto a position that has no PO yet. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-teams-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class TeamsSpocAndHireWithoutPoIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    // permissions are re-read from the stored user on every request, so each role is a real user
    static final RequestPostProcessor BASIC = user("qa-teams-basic");
    static final RequestPostProcessor FULL = user("qa-teams-full");

    private void ensureUser(String name, java.util.Set<Permission> perms) {
        AppUser a = users.findByUsername(name).orElseGet(() -> new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.PMO));
        a.setMustChangePassword(false);
        a.setPermissionSet(perms);
        users.save(a);
    }

    @BeforeEach
    void setUp() {
        // manages POs, people and projects, but has none of the three new permissions
        java.util.Set<Permission> basic = java.util.EnumSet.of(Permission.PROJECTS, Permission.PO_EDIT, Permission.PO_LINES, Permission.PO_PRICES, Permission.POSITIONS, Permission.POSITION_PO, Permission.SPOC_DIRECTORY, Permission.EMPLOYEES_ADD,
                Permission.EMPLOYEES_FILL, Permission.EDIT_NAME_ID, Permission.EDIT_CONTACTS, Permission.EDIT_HR, Permission.EDIT_SKILLS, Permission.EDIT_SALARY, Permission.EDIT_BUDGET, Permission.BULK_EDIT, Permission.EMPLOYEE_FILES, Permission.PAST_PO_WORK, Permission.REWARDS_EDIT, Permission.SEE_PROJECTS, Permission.SEE_POS, Permission.SEE_EMPLOYEES);
        ensureUser("qa-teams-basic", basic);
        // the same plus Teams, Project SPOC and Onboard without a PO (not an administrator)
        java.util.Set<Permission> full = java.util.EnumSet.copyOf(basic);
        full.addAll(java.util.List.of(Permission.TEAMS, Permission.PROJECT_SPOC, Permission.HIRE_WITHOUT_PO, Permission.NOTIFY_NO_PO));
        ensureUser("qa-teams-full", full);
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf())).build();
    }

    private JsonNode fetch(String url, RequestPostProcessor as) throws Exception {
        return json.readTree(mvc.perform(get(url).with(as)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected, RequestPostProcessor as) throws Exception {
        String s = mvc.perform(req.with(as).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private JsonNode vacancy(long id) throws Exception {
        for (JsonNode v : fetch("/api/vacancies", FULL)) if (v.get("id").asLong() == id) return v;
        throw new AssertionError("vacancy " + id + " not listed");
    }

    @Test
    void teamsOnPositionsAreListedAndNeedThePermission() throws Exception {
        long projectId = send(post("/api/projects"), Map.of("name", "Team Project", "clientName", "Client"), 201, FULL).get("id").asLong();

        long withTeam = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Backend Dev", "seniority", "Mid", "team", "  Payments  "), 201, FULL).get("id").asLong();
        assertThat(vacancy(withTeam).get("team").asText()).isEqualTo("Payments");

        // without the Teams permission the team is ignored on create, and the team endpoint is refused
        long noTeam = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Frontend Dev", "seniority", "Mid", "team", "Cards"), 201, BASIC).get("id").asLong();
        assertThat(vacancy(noTeam).get("team").isNull()).isTrue();
        send(put("/api/vacancies/" + noTeam + "/team"), Map.of("team", "Cards"), 403, BASIC);

        JsonNode set = send(put("/api/vacancies/" + noTeam + "/team"), Map.of("team", "Cards"), 200, FULL);
        assertThat(set.get("team").asText()).isEqualTo("Cards");
        HashMap<String, Object> clear = new HashMap<>();
        clear.put("team", "");
        assertThat(send(put("/api/vacancies/" + noTeam + "/team"), clear, 200, FULL).get("team").isNull()).isTrue();

        List<String> teams = json.convertValue(fetch("/api/teams", FULL), json.getTypeFactory().constructCollectionType(List.class, String.class));
        assertThat(teams).contains("Payments").doesNotContain("Cards");
    }

    /** Changes other people make to projects and candidates: only for those who chose them, gone once read. */
    @Test
    void changeNotifications() throws Exception {
        ensureUser("qa-teams-watch", java.util.EnumSet.of(Permission.NOTIFY_PROJECT_CHANGES, Permission.NOTIFY_EMPLOYEE_CHANGES,
                Permission.SEE_PROJECTS, Permission.SEE_EMPLOYEES, Permission.PROJECTS));
        RequestPostProcessor watcher = user("qa-teams-watch");
        String name = "Watched Project " + System.nanoTime();
        send(post("/api/projects"), Map.of("name", name, "clientName", "Client"), 201, FULL);

        String key = null;
        for (JsonNode c : fetch("/api/actions", watcher).get("changes"))
            if (name.equals(c.get("entityRef").asText())) {
                key = c.get("key").asText();
                assertThat(c.get("kind").asText()).isEqualTo("PROJECT_CHANGE");
                assertThat(c.get("by").asText()).isEqualTo("qa-teams-full");
                assertThat(c.get("details").isNull()).isTrue();   // no salary / budget / contact visibility: no details
            }
        assertThat(key).isNotNull();
        // not for people without the option, and never your own changes
        assertThat(fetch("/api/actions", FULL).get("changes").size()).isZero();
        send(post("/api/projects"), Map.of("name", name + " (own)"), 201, watcher);
        for (JsonNode c : fetch("/api/actions", watcher).get("changes")) assertThat(c.get("entityRef").asText()).isNotEqualTo(name + " (own)");

        send(post("/api/actions/read"), Map.of("kind", "PROJECT_CHANGE", "keys", List.of(key)), 204, watcher);
        for (JsonNode c : fetch("/api/actions", watcher).get("changes")) assertThat(c.get("key").asText()).isNotEqualTo(key);
        send(post("/api/actions/read"), Map.of("kind", "NOT_A_KIND", "keys", List.of("1")), 204, watcher); // ignored
    }

    @Test
    void projectSpocIsKeptWithoutAPoAndStartsNewPos() throws Exception {
        LocalDate today = clock.today();
        // without the permission the SPOC is not stored
        JsonNode plain = send(post("/api/projects"), Map.of("name", "Spoc Plain", "spocName", "Nobody"), 201, BASIC);
        assertThat(plain.get("spocName").isNull()).isTrue();

        JsonNode p = send(post("/api/projects"), Map.of("name", "Spoc Project", "clientName", "Client",
                "spocName", "Mona Client", "spocEmail", "mona@client.test"), 201, FULL);
        long projectId = p.get("id").asLong();
        assertThat(p.get("spocName").asText()).isEqualTo("Mona Client");

        // an edit without the permission keeps it
        JsonNode edited = send(put("/api/projects/" + projectId), Map.of("name", "Spoc Project", "clientName", "Client 2"), 200, BASIC);
        assertThat(edited.get("spocName").asText()).isEqualTo("Mona Client");

        // a new PO on the project starts with the project's SPOC
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-SPOC-PRJ", "projectId", projectId,
                "startDate", today.toString(), "endDate", today.plusMonths(6).toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 10000, "headcount", 1))), 201, FULL);
        assertThat(po.get("spocName").asText()).isEqualTo("Mona Client");
        assertThat(po.get("spocEmail").asText()).isEqualTo("mona@client.test");

        // a project without a SPOC takes the SPOC of its PO; one that has a SPOC keeps it
        long bare = send(post("/api/projects"), Map.of("name", "Spoc From Po"), 201, BASIC).get("id").asLong();
        send(post("/api/purchase-orders"), Map.of("poNumber", "PO-SPOC-LINK", "projectId", bare, "spocName", "Omar Client",
                "spocEmail", "omar@client.test", "startDate", today.toString(), "endDate", today.plusMonths(6).toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 10000, "headcount", 1))), 201, BASIC);
        send(post("/api/purchase-orders"), Map.of("poNumber", "PO-SPOC-OTHER", "projectId", projectId, "spocName", "Someone Else",
                "startDate", today.toString(), "endDate", today.plusMonths(6).toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 10000, "headcount", 1))), 201, FULL);
        for (JsonNode pr : fetch("/api/projects", FULL)) {
            if (pr.get("id").asLong() == bare) assertThat(pr.get("spocName").asText()).isEqualTo("Omar Client");
            if (pr.get("id").asLong() == projectId) assertThat(pr.get("spocName").asText()).isEqualTo("Mona Client");
        }
    }

    @Test
    void onboardOntoAPositionWithoutAPoThenAssignThePo() throws Exception {
        LocalDate today = clock.today();
        long projectId = send(post("/api/projects"), Map.of("name", "Early Hire Project", "clientName", "Client"), 201, FULL).get("id").asLong();
        long vid = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Data Engineer", "seniority", "Mid", "team", "Data"), 201, FULL).get("id").asLong();

        // only offered to people who may onboard without a PO
        boolean offered = false;
        for (JsonNode o : fetch("/api/allocation-options?withoutPo=true", FULL)) if (o.has("vacancyId") && o.get("vacancyId").asLong() == vid) offered = true;
        assertThat(offered).isTrue();
        for (JsonNode o : fetch("/api/allocation-options?withoutPo=true", BASIC)) assertThat(o.has("vacancyId") && o.get("vacancyId").asLong() == vid).isFalse();

        Map<String, Object> hire = Map.of("autoGenerateId", true, "fullName", "Early Bird", "email", "early.bird@example.test",
                "phone", "+201000000777", "role", "Data Engineer", "hireDate", today.toString(), "vacancyId", vid);
        JsonNode refused = send(post("/api/employees"), hire, 422, BASIC);
        assertThat(refused.toString()).contains("Onboard without a PO");

        JsonNode e = send(post("/api/employees"), hire, 201, FULL);
        long empPk = e.get("id").asLong();
        assertThat(e.get("team").asText()).isEqualTo("Data");              // taken from the position
        JsonNode filled = vacancy(vid);
        assertThat(filled.get("status").asText()).isEqualTo("FILLED");
        assertThat(filled.get("poMissing").asBoolean()).isTrue();

        // "position filled": only for users who chose it; gone for a user once they read it, still there for others
        java.util.Set<Permission> news = java.util.EnumSet.of(Permission.NOTIFY_VACANCY_FILLED, Permission.SEE_EMPLOYEES);
        ensureUser("qa-teams-news-1", news);
        ensureUser("qa-teams-news-2", news);
        String key = null;
        for (JsonNode f : fetch("/api/actions", user("qa-teams-news-1")).get("filled"))
            if (f.get("vacancyId").asLong() == vid) { key = f.get("key").asText(); assertThat(f.get("name").asText()).isEqualTo("Early Bird"); }
        assertThat(key).isNotNull();
        assertThat(fetch("/api/actions", BASIC).get("filled").size()).isZero();
        send(post("/api/actions/filled/read"), Map.of("keys", List.of(key)), 204, user("qa-teams-news-1"));
        send(post("/api/actions/filled/read"), Map.of("keys", List.of(key)), 204, user("qa-teams-news-1")); // twice is fine
        for (JsonNode f : fetch("/api/actions", user("qa-teams-news-1")).get("filled")) assertThat(f.get("key").asText()).isNotEqualTo(key);
        boolean stillForOthers = false;
        for (JsonNode f : fetch("/api/actions", user("qa-teams-news-2")).get("filled")) if (f.get("key").asText().equals(key)) stillForOthers = true;
        assertThat(stillForOthers).isTrue();

        // the bell only holds the notifications ticked for the user: BASIC sees the sections but has none ticked
        JsonNode basicBell = fetch("/api/actions", BASIC);
        assertThat(basicBell.get("noPo").size()).isZero();
        assertThat(basicBell.get("items").size()).isZero();
        assertThat(basicBell.get("newIds").size()).isZero();
        // ticked but without a section it is about: still not sent
        ensureUser("qa-teams-notify-blind", java.util.EnumSet.of(Permission.NOTIFY_NO_PO, Permission.SEE_DASHBOARD));
        assertThat(fetch("/api/actions", user("qa-teams-notify-blind")).get("noPo").size()).isZero();

        // still waiting for a PO, now with the person named
        boolean waiting = false;
        for (JsonNode n : fetch("/api/actions", FULL).get("noPo"))
            if (n.get("vacancyId").asLong() == vid) { waiting = true; assertThat(n.get("filledByName").asText()).isEqualTo("Early Bird"); }
        assertThat(waiting).isTrue();

        // the employee list shows the project even without a PO
        for (JsonNode s : fetch("/api/employees", FULL))
            if (s.get("id").asLong() == empPk) assertThat(s.get("projectName").asText()).isEqualTo("Early Hire Project");

        // the PO arrives: the position and the person go on its line
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-EARLY-1", "projectId", projectId,
                "startDate", today.toString(), "endDate", today.plusMonths(12).toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Data", "monthlyRate", 40000, "headcount", 1))), 201, FULL);
        long line = po.get("lineItems").get(0).get("id").asLong();
        JsonNode placed = send(put("/api/vacancies/" + vid + "/po"), Map.of("lineItemId", line), 200, FULL);
        assertThat(placed.get("poNumber").asText()).isEqualTo("PO-EARLY-1");

        boolean onPo = false;
        for (JsonNode s : fetch("/api/employees", FULL))
            if (s.get("id").asLong() == empPk) onPo = "PO-EARLY-1".equals(s.path("currentPoNumber").asText());
        assertThat(onPo).isTrue();
        for (JsonNode n : fetch("/api/actions", FULL).get("noPo")) assertThat(n.get("vacancyId").asLong()).isNotEqualTo(vid);
    }
}
