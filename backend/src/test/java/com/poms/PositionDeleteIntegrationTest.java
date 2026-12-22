package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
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

/** Deleting an open or on-hold position for good: only with "Delete open positions", never a filled or cancelled one. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-position-delete-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class PositionDeleteIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;

    @BeforeEach
    void setUp() {
        // everything around it, but not the permission itself
        account("qa-pos-manager", EnumSet.of(Permission.SEE_PROJECTS, Permission.SEE_POS, Permission.SEE_EMPLOYEES, Permission.PROJECTS, Permission.POSITIONS, Permission.DELETE));
        account("qa-pos-deleter", EnumSet.of(Permission.SEE_PROJECTS, Permission.SEE_POS, Permission.SEE_EMPLOYEES, Permission.POSITION_DELETE));
        if (!users.existsByUsername("qa-pos-admin")) {
            AppUser u = new AppUser("qa-pos-admin", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            u.setMustChangePassword(false);
            users.save(u);
        }
    }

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

    private JsonNode project(MockMvc mvc, String name) throws Exception {
        for (JsonNode p : call(mvc, get("/api/projects"), null, 200)) if (p.get("name").asText().equals(name)) return p;
        throw new AssertionError("no project " + name);
    }

    private long open(MockMvc mvc, long projectId, String role) throws Exception {
        return call(mvc, post("/api/vacancies"), Map.of("projectId", projectId, "role", role), 201).get("id").asLong();
    }

    private JsonNode vacancy(MockMvc mvc, String status, long id) throws Exception {
        for (JsonNode v : call(mvc, get("/api/vacancies").param("status", status), null, 200)) if (v.get("id").asLong() == id) return v;
        return null;
    }

    @Test
    void onlyWithItsPermissionAndOnlyWhileOpenOrOnHold() throws Exception {
        MockMvc manager = as("qa-pos-manager"), deleter = as("qa-pos-deleter"), admin = as("qa-pos-admin");
        long atlas = project(admin, "Atlas Digital Banking").get("id").asLong();

        long mistake = open(manager, atlas, "Opened by mistake");
        call(manager, delete("/api/vacancies/" + mistake), null, 403);
        assertThat(vacancy(admin, "OPEN", mistake)).isNotNull();
        call(deleter, post("/api/vacancies/" + mistake + "/cancel"), Map.of("reason", "x"), 403);   // deleting doesn't bring cancelling
        call(deleter, delete("/api/vacancies/" + mistake), null, 204);
        assertThat(vacancy(admin, "OPEN", mistake)).isNull();
        call(deleter, delete("/api/vacancies/" + mistake), null, 404);
        assertThat(call(admin, get("/api/history").param("type", "Project").param("id", "" + atlas), null, 200).toString())
                .contains("VACANCY_DELETED").contains("Opened by mistake");

        long held = open(manager, atlas, "On hold");
        call(manager, post("/api/vacancies/" + held + "/hold"), Map.of("reason", "paused"), 200);
        call(admin, delete("/api/vacancies/" + held), null, 204);

        long cancelled = open(manager, atlas, "Cancelled");
        call(manager, post("/api/vacancies/" + cancelled + "/cancel"), Map.of("reason", "not needed"), 200);
        call(deleter, delete("/api/vacancies/" + cancelled), null, 422);
        assertThat(vacancy(admin, "CANCELLED", cancelled)).isNotNull();

        JsonNode filled = call(admin, get("/api/vacancies").param("status", "FILLED"), null, 200).get(0);
        call(deleter, delete("/api/vacancies/" + filled.get("id").asLong()), null, 422);
    }

    @Test
    void aReplacementVacancyIsNoLongerWaitedForOnTheLeaver() throws Exception {
        MockMvc deleter = as("qa-pos-deleter"), admin = as("qa-pos-admin");
        JsonNode replacement = null;
        for (JsonNode v : call(admin, get("/api/vacancies").param("status", "OPEN"), null, 200))
            if ("EMP-1003".equals(v.path("vacatedByEmployeeId").asText())) replacement = v;
        assertThat(replacement).isNotNull();
        long leaver = replacement.get("vacatedById").asLong();
        assertThat(call(admin, get("/api/employees/" + leaver), null, 200).get("replacementRequested").asBoolean()).isTrue();
        call(deleter, delete("/api/vacancies/" + replacement.get("id").asLong()), null, 204);
        assertThat(call(admin, get("/api/employees/" + leaver), null, 200).get("replacementRequested").asBoolean()).isFalse();
        assertThat(call(admin, get("/api/history").param("type", "Employee").param("id", "" + leaver), null, 200).toString()).contains("VACANCY_DELETED");
    }
}
