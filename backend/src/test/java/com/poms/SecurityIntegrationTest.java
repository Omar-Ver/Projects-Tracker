package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Sign-in, roles, forced password change and CSRF, using real sessions (no mocked users). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-security;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-",
        "poms.admin-username=boss",
        "poms.admin-password=First-Pass-2026"
})
class SecurityIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    private MockHttpSession login(String user, String password) throws Exception {
        MvcResult r = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"" + user + "\",\"password\":\"" + password + "\"}"))
                .andExpect(status().isOk()).andReturn();
        return (MockHttpSession) r.getRequest().getSession(false);
    }

    @Test
    void fullSignInJourney() throws Exception {
        // signed out: API is closed, branding is public
        mvc.perform(get("/api/employees")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/settings/public")).andExpect(status().isOk());
        mvc.perform(get("/api/auth/me")).andExpect(jsonPath("$.authenticated").value(false));
        mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"boss\",\"password\":\"wrong-one-1\"}"))
                .andExpect(status().isUnauthorized());

        // first sign-in with the configured password: must change it before anything else
        MockHttpSession admin = login("BOSS", "First-Pass-2026");
        mvc.perform(get("/api/auth/me").session(admin))
                .andExpect(jsonPath("$.user.mustChangePassword").value(true))
                .andExpect(jsonPath("$.permissions.admin").value(true));
        mvc.perform(get("/api/employees").session(admin)).andExpect(status().isForbidden());

        // change-password needs the CSRF token
        String change = "{\"currentPassword\":\"First-Pass-2026\",\"newPassword\":\"Better-Pass-77\"}";
        mvc.perform(post("/api/auth/change-password").session(admin).contentType(MediaType.APPLICATION_JSON).content(change))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/auth/change-password").session(admin).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(change))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/employees").session(admin)).andExpect(status().isOk());

        // admin creates a viewer; the viewer can read but not change anything
        JsonNode created = json.readTree(mvc.perform(post("/api/users").session(admin).with(csrf())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"reader\",\"fullName\":\"Read Only\",\"role\":\"VIEWER\",\"password\":\"Reader-Pass-1\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        assertThat(created.get("temporaryPassword").asText()).isEqualTo("Reader-Pass-1");
        long readerId = created.get("user").get("id").asLong();

        MockHttpSession viewer = login("reader", "Reader-Pass-1");
        mvc.perform(post("/api/auth/change-password").session(viewer).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentPassword\":\"Reader-Pass-1\",\"newPassword\":\"Reader-Pass-2\"}")).andExpect(status().isNoContent());
        mvc.perform(get("/api/dashboard").session(viewer)).andExpect(status().isOk());
        mvc.perform(post("/api/projects").session(viewer).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Nope\"}")).andExpect(status().isForbidden());
        mvc.perform(get("/api/users").session(viewer)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/projects/1").session(viewer).with(csrf())).andExpect(status().isForbidden());

        // promoting the viewer to manager applies on the next request, without signing in again
        mvc.perform(put("/api/users/" + readerId).session(admin).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"fullName\":\"Read Only\",\"role\":\"MANAGER\",\"enabled\":true}")).andExpect(status().isOk());
        mvc.perform(post("/api/projects").session(viewer).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Created by manager\"}")).andExpect(status().isCreated());

        // disabling the account signs the user out immediately
        mvc.perform(put("/api/users/" + readerId).session(admin).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"fullName\":\"Read Only\",\"role\":\"MANAGER\",\"enabled\":false}")).andExpect(status().isOk());
        mvc.perform(get("/api/dashboard").session(viewer)).andExpect(status().isUnauthorized());

        // the last administrator can't lock themselves out
        mvc.perform(get("/api/users").session(admin)).andExpect(status().isOk());
        long bossId = -1;
        for (JsonNode u : json.readTree(mvc.perform(get("/api/users").session(admin)).andReturn().getResponse().getContentAsString()))
            if (u.get("username").asText().equals("boss")) bossId = u.get("id").asLong();
        mvc.perform(delete("/api/users/" + bossId).session(admin).with(csrf())).andExpect(status().isUnprocessableEntity());

        mvc.perform(post("/api/auth/logout").session(admin).with(csrf())).andExpect(status().isNoContent());
        mvc.perform(get("/api/employees").session(admin)).andExpect(status().isUnauthorized());
    }
}
