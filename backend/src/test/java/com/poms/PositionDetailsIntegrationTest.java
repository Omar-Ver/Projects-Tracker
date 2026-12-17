package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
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
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Changing the details of an open position: title, team, project, available from, notes. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-position-details-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class PositionDetailsIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-positions")) {
            AppUser a = new AppUser("qa-positions", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-positions").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
    }

    private JsonNode call(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    @Test
    void anOpenPositionsDetailsCanBeChangedButNotOnceItIsCancelled() throws Exception {
        long a = call(post("/api/projects"), Map.of("name", "Positions A"), 201).get("id").asLong();
        long b = call(post("/api/projects"), Map.of("name", "Positions B"), 201).get("id").asLong();
        JsonNode v = call(post("/api/vacancies"), Map.of("projectId", a, "role", "Backend Dev", "availableFrom", clock.today().toString()), 201);
        long id = v.get("id").asLong();

        JsonNode changed = call(put("/api/vacancies/" + id), Map.of("role", "Senior Backend Developer", "team", "Payments", "projectId", b,
                "availableFrom", clock.today().plusDays(10).toString(), "notes", "Java 21"), 200);
        assertThat(changed.get("role").asText()).isEqualTo("Senior Backend Developer");
        assertThat(changed.get("team").asText()).isEqualTo("Payments");
        assertThat(changed.get("projectId").asLong()).isEqualTo(b);
        assertThat(changed.get("availableFrom").asText()).isEqualTo(clock.today().plusDays(10).toString());
        assertThat(changed.get("notes").asText()).isEqualTo("Java 21");

        call(put("/api/vacancies/" + id), Map.of("role", " "), 400);   // a title is required
        call(post("/api/vacancies/" + id + "/cancel"), Map.of("reason", "Not needed"), 200);
        call(put("/api/vacancies/" + id), Map.of("role", "Anything"), 422);
    }
}
