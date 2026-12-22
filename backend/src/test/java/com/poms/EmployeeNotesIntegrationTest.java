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

/** Notes on a profile: added with "Add notes", newest first, editable by their author for 48 hours only. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-notes-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class EmployeeNotesIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate jdbc;

    @BeforeEach
    void setUp() {
        account("qa-note-writer", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EMPLOYEE_NOTES));
        account("qa-note-other", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EMPLOYEE_NOTES));
        account("qa-note-reader", EnumSet.of(Permission.SEE_EMPLOYEES));
    }

    private void account(String name, Set<Permission> perms) {
        if (users.existsByUsername(name)) return;
        AppUser u = new AppUser(name, name.equals("qa-note-writer") ? "Nora Writer" : "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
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
    void notesPileUpAndAreEditableByTheirAuthorFor48Hours() throws Exception {
        MockMvc writer = as("qa-note-writer"), other = as("qa-note-other"), reader = as("qa-note-reader");
        long id = call(writer, get("/api/employees"), null, 200).get(0).get("id").asLong();
        String base = "/api/employees/" + id + "/notes";

        // without "Add notes" nothing is added; an empty note is refused
        call(reader, post(base), Map.of("text", "Hello"), 403);
        call(writer, post(base), Map.of("text", "  "), 422);

        JsonNode first = call(writer, post(base), Map.of("text", "Interview went well"), 201);
        assertThat(first.get("createdByName").asText()).isEqualTo("Nora Writer");
        assertThat(first.get("canEdit").asBoolean()).isTrue();
        JsonNode second = call(other, post(base), Map.of("text", "Asked for a later start"), 201);

        // newest first; everyone who sees the profile reads them, and the newest is kept on the profile
        JsonNode list = call(reader, get(base), null, 200);
        assertThat(list.get(0).get("id").asLong()).isEqualTo(second.get("id").asLong());
        assertThat(list.get(0).get("canEdit").asBoolean()).isFalse();
        assertThat(call(reader, get("/api/employees/" + id), null, 200).get("notes").asText()).isEqualTo("Asked for a later start");

        // only the author changes a note, and only within 48 hours
        call(other, put(base + "/" + first.get("id").asLong()), Map.of("text", "Changed by someone else"), 403);
        JsonNode edited = call(writer, put(base + "/" + first.get("id").asLong()), Map.of("text", "Interview went very well"), 200);
        assertThat(edited.get("text").asText()).isEqualTo("Interview went very well");
        assertThat(edited.get("editedAt").isNull()).isFalse();

        jdbc.update("UPDATE employee_notes SET created_at = DATEADD('HOUR', -49, created_at) WHERE id = ?", first.get("id").asLong());
        call(writer, put(base + "/" + first.get("id").asLong()), Map.of("text", "Too late"), 422);
        assertThat(call(writer, get(base), null, 200).get(1).get("canEdit").asBoolean()).isFalse();
    }
}
