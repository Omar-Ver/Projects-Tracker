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
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Work e-mail: set from the profile with "Contact details", valid and unique, shown only to those who see contacts. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-work-email-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class WorkEmailIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate jdbc;

    @BeforeEach
    void setUp() {
        account("qa-contacts", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.SEE_CONTACTS, Permission.EDIT_CONTACTS));
        account("qa-sees-contacts", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.SEE_CONTACTS));
        account("qa-no-contacts", EnumSet.of(Permission.SEE_EMPLOYEES));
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

    @Test
    void workEmailIsSetByContactEditorsAndStaysUnique() throws Exception {
        MockMvc editor = as("qa-contacts"), viewer = as("qa-sees-contacts"), hidden = as("qa-no-contacts");
        JsonNode list = call(editor, get("/api/employees"), null, 200);
        long a = list.get(0).get("id").asLong(), b = list.get(1).get("id").asLong();

        // still empty, but optional: it doesn't count as missing info
        assertThat(list.get(0).get("workEmail").isNull()).isTrue();
        assertThat(list.get(0).get("missing").toString()).doesNotContain("WORK_EMAIL");

        // only "Contact details" may set it; a bad address is refused
        call(viewer, put("/api/employees/" + a + "/work-email"), Map.of("workEmail", "x@corp.com"), 403);
        call(editor, put("/api/employees/" + a + "/work-email"), Map.of("workEmail", "not-an-email"), 422);

        JsonNode set = call(editor, put("/api/employees/" + a + "/work-email"), Map.of("workEmail", " Ahmed.Ali@Corp.com "), 200);
        assertThat(set.get("workEmail").asText()).isEqualTo("Ahmed.Ali@Corp.com");
        assertThat(call(viewer, get("/api/employees/" + a), null, 200).get("workEmail").asText()).isEqualTo("Ahmed.Ali@Corp.com");
        // hidden from people who don't see contact details
        assertThat(call(hidden, get("/api/employees/" + a), null, 200).get("workEmail").isNull()).isTrue();

        // the same address (any capitals) can't go to someone else
        call(editor, put("/api/employees/" + b + "/work-email"), Map.of("workEmail", "ahmed.ali@corp.com"), 422);

        // searching by e-mail finds it; blank removes it
        JsonNode found = call(editor, get("/api/employees?q=ahmed.ali@corp&field=email"), null, 200);
        assertThat(found.size()).isEqualTo(1);
        assertThat(call(editor, put("/api/employees/" + a + "/work-email"), Map.of("workEmail", ""), 200).get("workEmail").isNull()).isTrue();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM audit_log WHERE action = 'WORK_EMAIL_SET'", Long.class)).isEqualTo(2L);
    }
}
