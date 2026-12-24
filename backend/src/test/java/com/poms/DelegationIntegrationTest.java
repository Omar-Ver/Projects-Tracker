package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.repository.AuditRepository;
import com.poms.service.ClockService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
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

/** Lending permissions for a period: only while acting for the delegator, recorded on their behalf, gone when it ends. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-delegation-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class DelegationIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired AuditRepository audit;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;

    private AppUser account(String name, Set<Permission> perms) {
        AppUser u = users.findByUsername(name).orElseGet(() -> new AppUser(name, name.toUpperCase(), encoder.encode("qa-pass-123"), UserRole.CUSTOM));
        u.setPermissionSet(perms);
        u.setMustChangePassword(false);
        return users.save(u);
    }

    /** Requests as this user (permissions are reloaded from the database), in one browser session. */
    private MockMvc as(String name) {
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(name).authorities(new SimpleGrantedAuthority("PERM_SEE_EMPLOYEES")))).build();
    }

    private JsonNode call(MockMvc mvc, MockHttpSession session, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (session != null) req = req.session(session);
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    /** The Edit window's body: everything as stored, with a new job title. */
    private Map<String, Object> retitle(JsonNode d, String role) {
        Map<String, Object> extra = new HashMap<>();
        for (String k : List.of("shortName", "team", "recruiter", "noticePeriod", "positionBudget", "resignationReason", "resignedOn", "notes", "contractEndDate", "seniority"))
            extra.put(k, d.get(k).isNull() ? null : d.get(k).isNumber() ? d.get(k).decimalValue() : d.get(k).asText());
        Map<String, Object> b = new HashMap<>();
        for (String k : List.of("employeeId", "fullName", "email", "phone", "hireDate", "monthlySalary", "skills", "experienceYears"))
            b.put(k, d.get(k).isNull() ? null : d.get(k).isNumber() ? d.get(k).numberValue() : d.get(k).asText());
        b.put("role", role);
        b.put("extra", extra);
        return b;
    }

    private boolean meHas(MockMvc mvc, MockHttpSession s, String perm) throws Exception {
        List<String> p = new ArrayList<>();
        call(mvc, s, get("/api/auth/me"), null, 200).get("permissions").forEach(x -> p.add(x.asText()));
        return p.contains(perm);
    }

    @Test
    void permissionsAreLentForAPeriodAndUsedOnTheDelegatorsBehalf() throws Exception {
        account("qa-del-admin", EnumSet.allOf(Permission.class));
        AppUser a = account("qa-del-a", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EDIT_HR, Permission.DELEGATE));
        AppUser b = account("qa-del-b", EnumSet.of(Permission.SEE_EMPLOYEES));
        account("qa-del-c", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EDIT_HR));
        MockMvc admin = as("qa-del-admin"), byA = as("qa-del-a"), byB = as("qa-del-b"), byC = as("qa-del-c");
        LocalDate t = clock.today();

        // someone to edit
        long projectId = call(admin, null, post("/api/projects"), Map.of("name", "Delegation Project"), 201).get("id").asLong();
        JsonNode po = call(admin, null, post("/api/purchase-orders"), Map.of("poNumber", "PO-DELEG", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(1).toString(), "endDate", t.plusMonths(11).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2))), 201);
        long pk = call(admin, null, post("/api/employees"), new HashMap<>(Map.of("autoGenerateId", true, "fullName", "Delegated Edit", "email", "deleg@example.test",
                "phone", "+201239990001", "role", "Dev", "hireDate", t.toString(), "lineItemId", po.get("lineItems").get(0).get("id").asLong())), 201).get("id").asLong();
        JsonNode d = call(admin, null, get("/api/employees/" + pk), null, 200);

        // only people given "Delegate my permissions" can delegate, only what they hold, never administration
        Map<String, Object> req = new HashMap<>(Map.of("delegateId", b.getId(), "permissions", List.of("EDIT_HR"),
                "startDate", t.toString(), "endDate", t.plusDays(3).toString(), "reason", "Annual leave"));
        call(byC, null, post("/api/me/delegations"), req, 403);
        // their own password is asked for again: missing or wrong, nothing is lent
        call(byA, null, post("/api/me/delegations"), req, 422);
        req.put("password", "not-my-password");
        call(byA, null, post("/api/me/delegations"), req, 422);
        req.put("password", "qa-pass-123");
        call(byA, null, post("/api/me/delegations"), Map.of("delegateId", b.getId(), "permissions", List.of("EDIT_SALARY"),
                "startDate", t.toString(), "endDate", t.plusDays(3).toString()), 422);
        call(byA, null, post("/api/me/delegations"), Map.of("delegateId", b.getId(), "permissions", List.of("ADMIN"),
                "startDate", t.toString(), "endDate", t.plusDays(3).toString()), 422);
        long id = call(byA, null, post("/api/me/delegations"), req, 201).get("id").asLong();

        // B sees it, but has nothing extra until acting for A
        MockHttpSession s = new MockHttpSession();
        JsonNode mine = call(byB, s, get("/api/me/delegations"), null, 200);
        assertThat(mine.get("received").get(0).get("status").asText()).isEqualTo("ACTIVE");
        assertThat(mine.get("actingFor").isNull()).isTrue();
        call(byB, s, put("/api/employees/" + pk), retitle(d, "Not Yet"), 403);

        // acting for A: the edit goes through and is recorded on A's behalf
        call(byB, s, post("/api/me/acting-for/" + id), null, 200);
        assertThat(meHas(byB, s, "EDIT_HR")).isTrue();
        assertThat(call(byB, s, put("/api/employees/" + pk), retitle(d, "Acting Title"), 200).get("role").asText()).isEqualTo("Acting Title");
        var entry = audit.findByEntityTypeAndEntityIdOrderByOccurredAtDescIdDesc("Employee", pk).stream()
                .filter(x -> x.getAction().equals("EMPLOYEE_UPDATED")).findFirst().orElseThrow();
        assertThat(entry.getUsername()).isEqualTo("qa-del-b");
        assertThat(entry.getOnBehalfOf()).isEqualTo("qa-del-a");
        JsonNode role = null;
        for (JsonNode u : call(admin, null, get("/api/employees/" + pk + "/field-updates"), null, 200)) if (u.get("field").asText().equals("role")) role = u;
        assertThat(role.get("by").asText()).isEqualTo("qa-del-b");
        assertThat(role.get("onBehalfOf").asText()).isEqualTo("qa-del-a");

        // stopping: back to B's own permissions
        call(byB, s, delete("/api/me/acting-for"), null, 200);
        call(byB, s, put("/api/employees/" + pk), retitle(d, "After Stop"), 403);

        // after the last day it is gone by itself
        call(byB, s, post("/api/me/acting-for/" + id), null, 200);
        TestDate.set(clock, t.plusDays(4));
        call(byB, s, put("/api/employees/" + pk), retitle(d, "Too Late"), 403);
        assertThat(meHas(byB, s, "EDIT_HR")).isFalse();
        call(byB, s, post("/api/me/acting-for/" + id), null, 422);
        // over: gone from both profiles, still listed for administrators
        assertThat(call(byB, s, get("/api/me/delegations"), null, 200).get("received").size()).isZero();
        assertThat(call(byA, null, get("/api/me/delegations"), null, 200).get("given").size()).isZero();
        TestDate.reset(clock);

        // ended early by A: gone on B's next click
        call(byB, s, post("/api/me/acting-for/" + id), null, 200);
        call(byA, null, post("/api/me/delegations/" + id + "/revoke"), null, 200);
        call(byB, s, put("/api/employees/" + pk), retitle(d, "Revoked"), 403);

        // A losing the permission takes it from B too
        long id2 = call(byA, null, post("/api/me/delegations"), req, 201).get("id").asLong();
        call(byB, s, post("/api/me/acting-for/" + id2), null, 200);
        assertThat(meHas(byB, s, "EDIT_HR")).isTrue();
        account("qa-del-a", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.DELEGATE));
        call(byB, s, put("/api/employees/" + pk), retitle(d, "Lost"), 403);
        assertThat(call(admin, null, get("/api/users/delegations"), null, 200).size()).isGreaterThanOrEqualTo(2);
    }

    @Test
    void theDateSimulatorCanBeGivenToSomeoneWhoIsNotAnAdministrator() throws Exception {
        account("qa-sim-yes", EnumSet.of(Permission.SEE_DASHBOARD, Permission.SIMULATE_DATE));
        account("qa-sim-no", EnumSet.of(Permission.SEE_DASHBOARD));
        LocalDate t = clock.today();
        call(as("qa-sim-no"), null, put("/api/system/date"), Map.of("date", t.plusDays(1).toString()), 403);
        call(as("qa-sim-yes"), null, put("/api/system/date"), Map.of("date", t.plusDays(1).toString()), 200);
        assertThat(call(as("qa-sim-yes"), null, get("/api/system/date"), null, 200).get("systemDate").asText()).isEqualTo(t.plusDays(1).toString());
        // theirs only
        assertThat(clock.today()).isEqualTo(t);
        assertThat(call(as("qa-sim-no"), null, get("/api/system/date"), null, 200).get("systemDate").asText()).isEqualTo(t.toString());
        call(as("qa-sim-yes"), null, delete("/api/system/date"), null, 200);
        call(as("qa-sim-no"), null, get("/api/system/date"), null, 200);
    }
}
