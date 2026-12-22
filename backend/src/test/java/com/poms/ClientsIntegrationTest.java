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

/** Clients own projects: created, renamed (projects follow), kept unique, deletable only when empty, and usable as a report filter. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-clients-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ClientsIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;

    @BeforeEach
    void setUp() {
        account("qa-clients", EnumSet.of(Permission.SEE_PROJECTS, Permission.PROJECTS, Permission.DELETE, Permission.SEE_POS, Permission.SEE_REPORTS));
        account("qa-client-viewer", EnumSet.of(Permission.SEE_PROJECTS));
        if (!users.existsByUsername("qa-client-admin")) {
            AppUser u = new AppUser("qa-client-admin", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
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

    private static byte[] picture(String format, int w, int h) throws Exception {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(new java.awt.image.BufferedImage(w, h, java.awt.image.BufferedImage.TYPE_INT_RGB), format, out);
        return out.toByteArray();
    }

    private JsonNode logo(MockMvc mvc, long id, byte[] bytes, int expected) throws Exception {
        String s = mvc.perform(multipart("/api/clients/" + id + "/logo").file(new org.springframework.mock.web.MockMultipartFile("file", "logo", "application/octet-stream", bytes)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isBlank() ? null : json.readTree(s);
    }

    @Test
    void aClientHasItsOwnLogo() throws Exception {
        MockMvc admin = as("qa-clients"), viewer = as("qa-client-viewer");
        long id = call(admin, post("/api/clients"), Map.of("name", "Logo Client"), 201).get("id").asLong();
        logo(viewer, id, picture("png", 300, 100), 403);
        logo(admin, id, "<svg onload='x'/>".getBytes(), 422);
        logo(admin, id, picture("bmp", 100, 100), 422);
        logo(admin, id, "GIF89a not really".getBytes(), 422);

        String png = logo(admin, id, picture("png", 600, 200), 200).get("logoUrl").asText();
        var shown = viewer.perform(get(png)).andExpect(status().isOk()).andReturn().getResponse();
        assertThat(shown.getContentType()).isEqualTo("image/png");
        assertThat(javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(shown.getContentAsByteArray())).getWidth()).isEqualTo(256);
        String jpg = logo(admin, id, picture("jpg", 80, 80), 200).get("logoUrl").asText();
        assertThat(jpg).isNotEqualTo(png);   // a new address, so no browser keeps the old one
        // a see-through picture stays see-through, whether full colour or a palette PNG: nothing is painted behind it
        for (int type : new int[]{java.awt.image.BufferedImage.TYPE_INT_ARGB, java.awt.image.BufferedImage.TYPE_BYTE_INDEXED}) {
            var clear = type == java.awt.image.BufferedImage.TYPE_INT_ARGB ? new java.awt.image.BufferedImage(600, 600, type)
                    : new java.awt.image.BufferedImage(600, 600, type, new java.awt.image.IndexColorModel(8, 2, new byte[]{0, (byte) 230}, new byte[]{0, 0}, new byte[]{0, 0}, 0));
            for (int x = 200; x < 400; x++) for (int y = 200; y < 400; y++) clear.setRGB(x, y, 0xFFE60000);
            var bytes = new java.io.ByteArrayOutputStream();
            javax.imageio.ImageIO.write(clear, "png", bytes);
            String at = logo(admin, id, bytes.toByteArray(), 200).get("logoUrl").asText();
            var back = javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(viewer.perform(get(at)).andReturn().getResponse().getContentAsByteArray()));
            assertThat(back.getRGB(0, 0) >>> 24).isZero();
            assertThat(back.getRGB(128, 128)).isEqualTo(0xFFE60000);
        }
        // a GIF is kept byte for byte (it may be animated)
        byte[] gif = picture("gif", 64, 64);
        String url = logo(admin, id, gif, 200).get("logoUrl").asText();
        assertThat(viewer.perform(get(url)).andReturn().getResponse().getContentAsByteArray()).isEqualTo(gif);

        call(viewer, delete("/api/clients/" + id + "/logo"), null, 403);
        assertThat(call(admin, delete("/api/clients/" + id + "/logo"), null, 200).get("logoUrl").isNull()).isTrue();
        call(admin, get("/api/clients/" + id + "/logo"), null, 404);
        logo(admin, id, gif, 200);
        call(admin, delete("/api/clients/" + id), null, 204);   // a client with a logo can still be deleted
    }

    @Test
    void clientsOwnProjects() throws Exception {
        MockMvc admin = as("qa-clients"), viewer = as("qa-client-viewer");

        // the demo projects each sit under their own client
        JsonNode list = call(viewer, get("/api/clients"), null, 200);
        assertThat(list.size()).isGreaterThanOrEqualTo(3);
        JsonNode northwind = null;
        for (JsonNode c : list) if (c.get("name").asText().equals("Northwind Bank")) northwind = c;
        assertThat(northwind).isNotNull();
        assertThat(northwind.get("projectNames").toString()).contains("Atlas Digital Banking");
        assertThat(northwind.get("poCount").asInt()).isPositive();
        assertThat(project(viewer, "Atlas Digital Banking").get("clientId").asLong()).isEqualTo(northwind.get("id").asLong());

        // only "Clients & projects" may create one; names are unique whatever the case
        Map<String, Object> acme = Map.of("name", "Acme Telecom", "code", "at", "color", "#7c3aed", "defaultCurrency", "usd");
        call(viewer, post("/api/clients"), acme, 403);
        JsonNode created = call(admin, post("/api/clients"), acme, 201);
        long acmeId = created.get("id").asLong();
        assertThat(created.get("code").asText()).isEqualTo("AT");
        assertThat(created.get("defaultCurrency").asText()).isEqualTo("USD");
        call(admin, post("/api/clients"), Map.of("name", " acme TELECOM "), 409);
        // commas separate clients in filters, so a name can't have one
        call(admin, post("/api/clients"), Map.of("name", "Acme, Inc."), 400);

        // a project made under it; an older caller sending only a name gets that client created
        Map<String, Object> pr = new HashMap<>(Map.of("name", "Acme Billing", "clientId", acmeId));
        assertThat(call(admin, post("/api/projects"), pr, 201).get("clientName").asText()).isEqualTo("Acme Telecom");
        JsonNode viaName = call(admin, post("/api/projects"), Map.of("name", "Globex Portal", "clientName", "Globex"), 201);
        assertThat(viaName.get("clientId").isNull()).isFalse();
        assertThat(call(admin, get("/api/clients/" + viaName.get("clientId").asLong()), null, 200).get("name").asText()).isEqualTo("Globex");

        // a PO is only for its own client's projects: positions and merges can't cross clients
        MockMvc boss = as("qa-client-admin");
        JsonNode northwindPo = null, otherPo = null;
        for (JsonNode o : call(boss, get("/api/purchase-orders"), null, 200)) {
            if ("Northwind Bank".equals(o.path("clientName").asText())) northwindPo = o;
            else if (otherPo == null && !o.path("clientName").asText().isEmpty()) otherPo = o;
        }
        assertThat(northwindPo).isNotNull();
        assertThat(otherPo).isNotNull();
        long acmeProject = project(admin, "Globex Portal").get("id").asLong();   // a project of another client (Globex)
        long northwindLine = northwindPo.get("lineItems").get(0).get("id").asLong();
        call(boss, post("/api/vacancies"), Map.of("projectId", acmeProject, "role", "QA", "lineItemId", northwindLine), 422);
        JsonNode waiting = call(boss, post("/api/vacancies"), Map.of("projectId", acmeProject, "role", "QA"), 201);
        long vacancyId = waiting.has("vacancyId") ? waiting.get("vacancyId").asLong() : waiting.get("id").asLong();
        JsonNode refused = call(boss, put("/api/vacancies/" + vacancyId + "/po"), Map.of("lineItemId", northwindLine), 422);
        assertThat(refused.toString()).contains("can only be used by its own client");
        call(boss, post("/api/purchase-orders/merge"), Map.of("keepId", northwindPo.get("id").asLong(), "removeId", otherPo.get("id").asLong()), 422);
        call(boss, post("/api/vacancies/" + vacancyId + "/cancel"), Map.of("reason", "test"), 200);

        // renaming the client renames it on its projects
        call(admin, put("/api/clients/" + acmeId), Map.of("name", "Acme Group", "code", "AG"), 200);
        assertThat(project(admin, "Acme Billing").get("clientName").asText()).isEqualTo("Acme Group");

        // a report limited to a client only covers that client's projects
        Map<String, Object> rep = new HashMap<>();
        rep.put("dataset", "pos"); rep.put("from", LocalDate.now().minusYears(2).toString()); rep.put("to", LocalDate.now().toString());
        rep.put("clientId", northwind.get("id").asLong());
        JsonNode report = call(admin, post("/api/reports/run"), rep, 200);
        assertThat(report.toString()).contains("client Northwind Bank").doesNotContain("Helios ERP Migration");

        // a client with projects can't be deleted; once empty it can
        call(admin, delete("/api/clients/" + acmeId), null, 422);
        call(admin, delete("/api/projects/" + project(admin, "Acme Billing").get("id").asLong()), null, 204);
        call(admin, delete("/api/clients/" + acmeId), null, 204);
        call(admin, get("/api/clients/" + acmeId), null, 404);
    }
}
