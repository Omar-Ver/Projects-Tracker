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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.LocalDate;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** A position's budget: set with or without a PO, taken over from the person who leaves, kept or changed when the PO arrives. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-posbudget-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class PositionBudgetIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    @Autowired JdbcTemplate jdbc;
    MockMvc mvc;
    static int n = 0;

    // the rights are the stored user's, whatever the request claims
    private static final RequestPostProcessor ALL = user("qa-posbudget"), NO_BUDGET = user("qa-nobudget"), LOOKS_ONLY = user("qa-seesbudget");

    private void someone(String name, UserRole role, Set<Permission> permissions) {
        if (users.existsByUsername(name)) return;
        AppUser a = new AppUser(name, "QA", encoder.encode("qa-pass-123"), role);
        if (permissions != null) a.setPermissionSet(permissions);
        a.setMustChangePassword(false);
        users.save(a);
    }

    @BeforeEach
    void setUp() {
        someone("qa-posbudget", UserRole.ADMIN, null);
        Set<Permission> noBudget = EnumSet.copyOf(UserRole.PMO.defaults());   // everything around positions, but no budgets
        noBudget.removeAll(Set.of(Permission.SEE_POSITION_BUDGET, Permission.EDIT_BUDGET));
        someone("qa-nobudget", UserRole.CUSTOM, noBudget);
        someone("qa-seesbudget", UserRole.CUSTOM, UserRole.VIEWER.defaults());
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf())).build();
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url).with(ALL)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception { return send(req, ALL, body, expected); }

    private JsonNode send(MockHttpServletRequestBuilder req, RequestPostProcessor who, Object body, int expected) throws Exception {
        String s = mvc.perform(req.with(who).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private JsonNode vacancy(long id) throws Exception {
        for (JsonNode v : fetch("/api/vacancies")) if (v.get("id").asLong() == id) return v;
        throw new AssertionError("vacancy " + id + " not listed");
    }

    private JsonNode replacementOf(long person) throws Exception {
        for (JsonNode v : fetch("/api/vacancies")) if (v.get("vacatedById").asLong() == person) return v;
        throw new AssertionError("no replacement for " + person);
    }

    private static Map<String, Object> budget(Object v) { Map<String, Object> m = new HashMap<>(); m.put("positionBudget", v); return m; }

    private long project() throws Exception {
        return send(post("/api/projects"), Map.of("name", "Budget Project " + ++n, "clientName", "Client"), 201).get("id").asLong();
    }

    /** A PO whose lines have a budget of 40,000 and 10 places. */
    private JsonNode po(long project) throws Exception {
        LocalDate t = clock.today();
        return send(post("/api/purchase-orders"), Map.of("poNumber", "PO-BUD-" + ++n, "projectId", project, "startDate", t.minusMonths(2).toString(), "endDate", t.plusMonths(12).toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 60000, "headcount", 10, "positionBudget", 40000),
                        Map.of("lineNumber", "2", "description", "QA", "monthlyRate", 50000, "headcount", 10))), 201);
    }

    private long hire(long line, Integer budget) throws Exception {
        int i = ++n;
        Map<String, Object> req = new HashMap<>(Map.of("autoGenerateId", true, "fullName", "Budget Person " + i, "email", "budget" + i + "@example.test",
                "phone", "+20100" + String.format("%07d", i), "role", "Developer", "hireDate", clock.today().minusDays(20).toString(), "lineItemId", line));
        if (budget != null) req.put("extra", Map.of("positionBudget", budget, "seniority", "Mid"));
        return send(post("/api/employees"), req, 201).get("id").asLong();
    }

    @Test
    void setWithoutPoThenKeptOrChangedWhenThePoArrives() throws Exception {
        long project = project();
        JsonNode lines = po(project).get("lineItems");
        long line = lines.get(0).get("id").asLong(), noBudgetLine = lines.get(1).get("id").asLong();

        // opened with a budget although there is no PO; the bell carries it to the Assign PO window
        long kept = send(post("/api/vacancies"), Map.of("projectId", project, "role", "Dev", "positionBudget", 35000), 201).get("id").asLong();
        boolean told = false;
        for (JsonNode a : fetch("/api/actions").get("noPo")) if (a.get("vacancyId").asLong() == kept) told = a.get("positionBudget").decimalValue().intValue() == 35000;
        assertThat(told).isTrue();
        assertThat(send(put("/api/vacancies/" + kept + "/po"), Map.of("lineItemId", line), 200).get("positionBudget").decimalValue()).isEqualByComparingTo("35000");

        // opened without one: added afterwards, then changed while assigning
        long later = send(post("/api/vacancies"), Map.of("projectId", project, "role", "Dev 2"), 201).get("id").asLong();
        assertThat(vacancy(later).get("positionBudget").isNull()).isTrue();
        assertThat(send(put("/api/vacancies/" + later + "/budget"), budget(30000), 200).get("positionBudget").decimalValue()).isEqualByComparingTo("30000");
        assertThat(send(put("/api/vacancies/" + later + "/po"), Map.of("lineItemId", line, "positionBudget", 38000), 200).get("positionBudget").decimalValue()).isEqualByComparingTo("38000");
        List<String> history = jdbc.queryForList("select details from audit_log where details like ? order by id", String.class, "%position budget%");
        assertThat(history).anyMatch(d -> d.contains("not set → 30000")).anyMatch(d -> d.contains("30000.00 → 38000"));

        // never had one: the line's; a line without one leaves it empty
        long none = send(post("/api/vacancies"), Map.of("projectId", project, "role", "Dev 3"), 201).get("id").asLong();
        assertThat(send(put("/api/vacancies/" + none + "/po"), Map.of("lineItemId", line), 200).get("positionBudget").decimalValue()).isEqualByComparingTo("40000");
        long empty = send(post("/api/vacancies"), Map.of("projectId", project, "role", "QA"), 201).get("id").asLong();
        assertThat(send(put("/api/vacancies/" + empty + "/po"), Map.of("lineItemId", noBudgetLine), 200).get("positionBudget").isNull()).isTrue();
    }

    @Test
    void aReplacementIsOnTheLeaversBudget() throws Exception {
        long line = po(project()).get("lineItems").get(0).get("id").asLong();
        String lwd = clock.today().plusDays(20).toString();

        // resigning with a last working day
        long a = hire(line, 47000);
        send(put("/api/employees/" + a + "/last-working-day"), Map.of("lastWorkingDay", lwd, "requireReplacement", true, "allowDuplicateVacancy", true), 200);
        JsonNode v = replacementOf(a);
        assertThat(v.get("positionBudget").decimalValue()).isEqualByComparingTo("47000");
        long vid = v.get("id").asLong();

        // one recorded without a budget (how older ones are stored) shows the leaver's, and editing other details doesn't store or report a budget change
        jdbc.update("update vacant_positions set position_budget = null where id = ?", vid);
        assertThat(vacancy(vid).get("positionBudget").decimalValue()).isEqualByComparingTo("47000");
        Map<String, Object> details = budget(47000);
        details.put("role", "Developer"); details.put("notes", "Only a note");
        send(put("/api/vacancies/" + vid), details, 200);
        assertThat(jdbc.queryForObject("select position_budget from vacant_positions where id = ?", java.math.BigDecimal.class, vid)).isNull();

        // changed on purpose: that one counts, until it is emptied again
        assertThat(send(put("/api/vacancies/" + vid + "/budget"), budget(45000), 200).get("positionBudget").decimalValue()).isEqualByComparingTo("45000");
        assertThat(vacancy(vid).get("positionBudget").decimalValue()).isEqualByComparingTo("45000");
        assertThat(send(put("/api/vacancies/" + vid + "/budget"), budget(null), 200).get("positionBudget").decimalValue()).isEqualByComparingTo("47000");

        // whoever is hired for it starts with it
        send(put("/api/vacancies/" + vid + "/budget"), budget(46000), 200);
        long hired = send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "New One", "email", "new.one.budget@example.test", "phone", "+201009990001",
                "role", "Developer", "hireDate", clock.today().plusDays(21).toString(), "vacancyId", vid, "extra", Map.of("seniority", "Mid")), 201).get("id").asLong();
        assertThat(fetch("/api/employees/" + hired).get("positionBudget").decimalValue()).isEqualByComparingTo("46000");
        send(put("/api/vacancies/" + vid + "/budget"), budget(1), 422);   // filled: the person's own budget counts now
    }

    @Test
    void onlyPeopleWhoSeeBudgetsAndOnlyValidAmounts() throws Exception {
        long project = project();
        long line = po(project).get("lineItems").get(0).get("id").asLong();
        long id = send(post("/api/vacancies"), Map.of("projectId", project, "role", "Dev", "positionBudget", 35000), 201).get("id").asLong();
        String url = "/api/vacancies/" + id + "/budget";
        send(put(url), NO_BUDGET, budget(1), 403);
        send(put(url), LOOKS_ONLY, budget(1), 403);   // sees them, but may not change positions
        send(put(url), budget(-1), 400);
        send(put(url), budget(12.345), 400);
        send(put(url), budget(9999999999999L), 400);
        // assigning without seeing budgets: theirs isn't taken and none is shown
        JsonNode v = send(put("/api/vacancies/" + id + "/po"), NO_BUDGET, Map.of("lineItemId", line, "positionBudget", 1), 200);
        assertThat(v.get("positionBudget").isNull()).isTrue();
        assertThat(vacancy(id).get("positionBudget").decimalValue()).isEqualByComparingTo("35000");
    }
}
