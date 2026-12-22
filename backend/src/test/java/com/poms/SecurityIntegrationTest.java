package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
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
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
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
    @Order(1) // starts from the configured first password; the other tests change it
    void fullSignInJourney() throws Exception {
        // signed out: API is closed, branding is public
        mvc.perform(get("/api/employees")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/settings/public")).andExpect(status().isOk())
                .andExpect(header().string("Content-Security-Policy", "frame-ancestors 'self'; base-uri 'self'; form-action 'self'"))
                .andExpect(header().string("X-Frame-Options", "SAMEORIGIN"));
        mvc.perform(get("/api/auth/me")).andExpect(jsonPath("$.authenticated").value(false));
        mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"boss\",\"password\":\"wrong-one-1\"}"))
                .andExpect(status().isUnauthorized());

        // first sign-in with the configured password: must change it before anything else
        MockHttpSession admin = login("BOSS", "First-Pass-2026");
        mvc.perform(get("/api/auth/me").session(admin))
                .andExpect(jsonPath("$.user.mustChangePassword").value(true))
                .andExpect(jsonPath("$.permissions[?(@ == 'ADMIN')]").exists());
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
                .content("{\"fullName\":\"Read Only\",\"role\":\"PMO\",\"enabled\":true}")).andExpect(status().isOk());
        mvc.perform(post("/api/projects").session(viewer).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Created by manager\"}")).andExpect(status().isCreated());

        // disabling the account signs the user out immediately
        mvc.perform(put("/api/users/" + readerId).session(admin).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"fullName\":\"Read Only\",\"role\":\"PMO\",\"enabled\":false}")).andExpect(status().isOk());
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

    @Test
    void permissionTogglesControlEachArea() throws Exception {
        MockHttpSession admin = signInAsFreshAdmin();
        // a Delivery & PMO Lead without "Delete Records"
        JsonNode created = json.readTree(mvc.perform(post("/api/users").session(admin).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"lead\",\"fullName\":\"Lead\",\"role\":\"PMO\",\"password\":\"Lead-Pass-11\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.user.permissions[?(@ == 'PROJECTS')]").exists())
                .andExpect(jsonPath("$.user.permissions[?(@ == 'DELETE')]").doesNotExist())
                .andReturn().getResponse().getContentAsString());
        long leadId = created.get("user").get("id").asLong();
        MockHttpSession lead = login("lead", "Lead-Pass-11");
        mvc.perform(post("/api/auth/change-password").session(lead).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentPassword\":\"Lead-Pass-11\",\"newPassword\":\"Lead-Pass-22\"}")).andExpect(status().isNoContent());

        JsonNode project = json.readTree(mvc.perform(post("/api/projects").session(lead).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Temp project\"}")).andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        long projectId = project.get("id").asLong();
        mvc.perform(delete("/api/projects/" + projectId).session(lead).with(csrf())).andExpect(status().isForbidden());
        mvc.perform(post("/api/invoices").session(lead).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"year\":2026,\"month\":1}")).andExpect(status().isForbidden());
        mvc.perform(get("/api/audit").session(lead)).andExpect(status().isForbidden());

        // admin toggles "Delete Records" on: applies on the lead's next request
        mvc.perform(put("/api/users/" + leadId).session(admin).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fullName\":\"Lead\",\"role\":\"CUSTOM\",\"permissions\":[\"PROJECTS\",\"DELETE\"],\"enabled\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roleLabel").value("Custom"));
        mvc.perform(delete("/api/projects/" + projectId).session(lead).with(csrf())).andExpect(status().isNoContent());

        // the project's own history and the global audit log both recorded it
        JsonNode history = json.readTree(mvc.perform(get("/api/history?type=Project&id=" + projectId).session(lead))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(history.get(0).get("action").asText()).isEqualTo("PROJECT_DELETED");
        assertThat(history.get(1).get("action").asText()).isEqualTo("PROJECT_CREATED");
        String log = mvc.perform(get("/api/audit").session(admin)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(log).contains("PERMISSIONS_CHANGED").contains("Delete Records");

        // demo one-click sign-in is off unless DEMO_LOGINS=true
        mvc.perform(get("/api/auth/demo-accounts")).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(post("/api/auth/demo-login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"admin@advansys-esc.com\"}")).andExpect(status().isNotFound());
    }

    @Test
    void adminResetUnlocksAnAccountLockedByWrongPasswords() throws Exception {
        MockHttpSession admin = signInAsFreshAdmin();
        long id = json.readTree(mvc.perform(post("/api/users").session(admin).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"locked.out\",\"fullName\":\"Locked Out\",\"role\":\"VIEWER\",\"password\":\"Locked-Pass-1\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("user").get("id").asLong();

        String wrong = "{\"username\":\"locked.out\",\"password\":\"not-my-pass-9\"}";
        for (int i = 0; i < 5; i++)
            mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON).content(wrong)).andExpect(status().isUnauthorized());
        // locked now: even the right password is refused
        mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"locked.out\",\"password\":\"Locked-Pass-1\"}")).andExpect(status().isTooManyRequests());

        // "ask an administrator to reset your password": the new temporary password gets through at once
        String temp = json.readTree(mvc.perform(post("/api/users/" + id + "/reset-password").session(admin).with(csrf()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("temporaryPassword").asText();
        MockHttpSession user = login("locked.out", temp);
        mvc.perform(get("/api/auth/me").session(user)).andExpect(jsonPath("$.user.mustChangePassword").value(true));
        mvc.perform(post("/api/auth/change-password").session(user).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"currentPassword\":\"" + temp + "\",\"newPassword\":\"Unlocked-Pass-2\"}")).andExpect(status().isNoContent());
        mvc.perform(get("/api/dashboard").session(user)).andExpect(status().isOk());
    }

    /** "boss" may already have changed the first password in the other test; accept either. */
    private MockHttpSession signInAsFreshAdmin() throws Exception {
        for (String pw : new String[]{"Better-Pass-77", "First-Pass-2026"}) {
            MvcResult r = mvc.perform(post("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                    .content("{\"username\":\"boss\",\"password\":\"" + pw + "\"}")).andReturn();
            if (r.getResponse().getStatus() != 200) continue;
            MockHttpSession s = (MockHttpSession) r.getRequest().getSession(false);
            if (pw.startsWith("First"))
                mvc.perform(post("/api/auth/change-password").session(s).with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"currentPassword\":\"First-Pass-2026\",\"newPassword\":\"Better-Pass-77\"}")).andExpect(status().isNoContent());
            return s;
        }
        throw new AssertionError("could not sign in as boss");
    }
}
