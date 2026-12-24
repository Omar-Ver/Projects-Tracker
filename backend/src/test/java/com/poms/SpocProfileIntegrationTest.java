package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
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

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** SPOC profiles: linked to POs by name, renames and emails carried to the POs, access by permission. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-spoc-profile-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class SpocProfileIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        // permissions come from each user's stored role (ActiveUserFilter refreshes them on every request)
        for (var u : new Object[][]{{"qa-spoc", UserRole.ADMIN}, {"qa-spoc-viewer", UserRole.VIEWER},
                {"qa-spoc-pmo", UserRole.PMO}, {"qa-spoc-none", UserRole.CUSTOM}}) {
            if (users.existsByUsername((String) u[0])) continue;
            AppUser a = new AppUser((String) u[0], "QA", encoder.encode("qa-pass-123"), (UserRole) u[1]);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = as("qa-spoc");
    }

    /** A client signed in as this user. */
    private MockMvc as(String username) {
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(username).authorities(new SimpleGrantedAuthority("PERM_NONE")))).build();
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        String s = mvc.perform(req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    @Test
    void profileLinksToPosAndCarriesRenamesAndEmail() throws Exception {
        JsonNode pos = fetch("/api/purchase-orders");
        long a = pos.get(0).get("id").asLong(), b = pos.get(1).get("id").asLong();
        send(put("/api/purchase-orders/spoc"), Map.of("poIds", List.of(a, b), "spocName", "Hana Adel"), 200);

        // a profile for an existing SPOC (different case) links to their POs and gives them its email
        JsonNode p = send(post("/api/spocs"), Map.of("name", " hana   ADEL ", "email", "hana@client.test", "phone", "+20 100 000 0000",
                "jobTitle", "Procurement Lead", "organization", "CBU", "notes", "Prefers email"), 201);
        long id = p.get("id").asLong();
        assertThat(p.get("name").asText()).isEqualTo("hana ADEL");
        assertThat(p.get("poCount").asInt()).isEqualTo(2);
        assertThat(fetch("/api/purchase-orders/" + a).get("spocName").asText()).isEqualTo("hana ADEL");
        assertThat(fetch("/api/purchase-orders/" + a).get("spocEmail").asText()).isEqualTo("hana@client.test");

        // duplicate names are refused, whatever the case
        send(post("/api/spocs"), Map.of("name", "HANA adel"), 409);
        send(post("/api/spocs"), Map.of("name", "Someone", "email", "not-an-email"), 400);

        // renaming the profile renames the SPOC on its POs, recorded in the PO history
        JsonNode renamed = send(put("/api/spocs/" + id), Map.of("name", "Hana Adel Mansour", "email", "hana.m@client.test", "phone", "+20 100 000 0000",
                "jobTitle", "Procurement Lead", "organization", "CBU"), 200);
        assertThat(renamed.get("poCount").asInt()).isEqualTo(2);
        JsonNode po = fetch("/api/purchase-orders/" + b);
        assertThat(po.get("spocName").asText()).isEqualTo("Hana Adel Mansour");
        assertThat(po.get("spocEmail").asText()).isEqualTo("hana.m@client.test");
        assertThat(fetch("/api/history?type=PurchaseOrder&id=" + b).toString()).contains("SPOC hana ADEL → Hana Adel Mansour");

        // assigning a PO by name uses the profile's spelling and email
        long c = pos.get(2).get("id").asLong();
        JsonNode assigned = send(put("/api/purchase-orders/spoc"), Map.of("poIds", List.of(c), "spocName", "hana adel mansour"), 200);
        assertThat(assigned.get(0).get("spocName").asText()).isEqualTo("Hana Adel Mansour");
        assertThat(assigned.get(0).get("spocEmail").asText()).isEqualTo("hana.m@client.test");
        assertThat(fetch("/api/spocs/" + id).get("poCount").asInt()).isEqualTo(3);
        assertThat(fetch("/api/spocs").toString()).contains("Procurement Lead");

        // deleting the profile keeps the SPOC on the POs
        mvc.perform(delete("/api/spocs/" + id)).andExpect(status().isNoContent());
        assertThat(fetch("/api/purchase-orders/" + a).get("spocName").asText()).isEqualTo("Hana Adel Mansour");
        mvc.perform(get("/api/spocs/" + id)).andExpect(status().isNotFound());
    }

    @Test
    void profilesFollowPermissions() throws Exception {
        // without the Project SPOC section: cannot read profiles
        as("qa-spoc-none").perform(get("/api/spocs")).andExpect(status().isForbidden());
        // read-only viewer: sees profiles, cannot create
        long id = send(post("/api/spocs"), Map.of("name", "Perm Check"), 201).get("id").asLong();
        as("qa-spoc-viewer").perform(get("/api/spocs/" + id)).andExpect(status().isOk());
        as("qa-spoc-viewer").perform(post("/api/spocs").contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Read Only\"}"))
                .andExpect(status().isForbidden());
        // PMO edits POs but has no "Delete Records": can edit, cannot delete
        as("qa-spoc-pmo").perform(put("/api/spocs/" + id).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Perm Check\",\"phone\":\"123\"}"))
                .andExpect(status().is(422));   // not a phone number
        as("qa-spoc-pmo").perform(put("/api/spocs/" + id).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Perm Check\",\"phone\":\"0100 000 0001\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.phone").value("+20 1000000001"));
        as("qa-spoc-pmo").perform(delete("/api/spocs/" + id)).andExpect(status().isForbidden());
    }
}
