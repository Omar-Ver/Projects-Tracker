package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Files on a profile: e-mails download (for Outlook), PDFs and pictures open in the browser, the type is checked. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-attachments-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class AttachmentIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired com.poms.repository.AppUserRepository users;
    @Autowired org.springframework.security.crypto.password.PasswordEncoder encoder;

    @org.junit.jupiter.api.BeforeEach
    void users() {
        for (String u : new String[]{"hr-editor", "viewer"}) if (!users.existsByUsername(u)) {
            com.poms.domain.AppUser x = new com.poms.domain.AppUser(u, u, encoder.encode(u + "-pass-1"), u.equals("viewer") ? com.poms.domain.UserRole.VIEWER : com.poms.domain.UserRole.PMO);
            x.setMustChangePassword(false);
            users.save(x);
        }
        // a viewer that "Files & CVs on profiles" is ticked for (signed-in users' permissions come from their record)
        if (!users.existsByUsername("files-viewer")) {
            com.poms.domain.AppUser x = new com.poms.domain.AppUser("files-viewer", "files-viewer", encoder.encode("files-viewer-pass-1"), com.poms.domain.UserRole.VIEWER);
            java.util.Set<com.poms.domain.Permission> set = x.getPermissionSet();
            set.add(com.poms.domain.Permission.SEE_FILES);
            x.setPermissionSet(set);
            x.setMustChangePassword(false);
            users.save(x);
        }
    }

    static final RequestPostProcessor EDITOR = user("hr-editor").authorities(new SimpleGrantedAuthority("PERM_EMPLOYEES"), new SimpleGrantedAuthority("PERM_EDIT_NAME_ID"), new SimpleGrantedAuthority("PERM_EDIT_CONTACTS"), new SimpleGrantedAuthority("PERM_EDIT_HR"), new SimpleGrantedAuthority("PERM_EDIT_SKILLS"), new SimpleGrantedAuthority("PERM_EDIT_SALARY"), new SimpleGrantedAuthority("PERM_EDIT_BUDGET"), new SimpleGrantedAuthority("PERM_BULK_EDIT"), new SimpleGrantedAuthority("PERM_EMPLOYEE_FILES"), new SimpleGrantedAuthority("PERM_PAST_PO_WORK"), new SimpleGrantedAuthority("PERM_REWARDS_EDIT"));
    // sees the files on profiles ("Files & CVs on profiles" ticked), may not attach any
    static final RequestPostProcessor VIEWER = user("files-viewer").authorities(new SimpleGrantedAuthority("PERM_EMPLOYEES"), new SimpleGrantedAuthority("PERM_SEE_FILES"));
    // sees people, but files weren't ticked for them
    static final RequestPostProcessor NO_FILES = user("viewer").authorities(new SimpleGrantedAuthority("PERM_EMPLOYEES"));

    private MockMvc mvc() { return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build(); }

    private JsonNode upload(MockMvc mvc, String name, byte[] data, int status) throws Exception {
        String body = mvc.perform(multipart("/api/employees/1/attachments").file(new MockMultipartFile("file", name, "application/octet-stream", data))
                        .param("note", "test note").with(csrf()).with(EDITOR))
                .andExpect(status().is(status)).andReturn().getResponse().getContentAsString();
        return json.readTree(body);
    }

    @Test
    void filesAreKeptCheckedAndServed() throws Exception {
        MockMvc mvc = mvc();
        byte[] eml = "Received: by mail\r\nFrom: Recruiter <r@example.test>\r\nSubject: Offer\r\n\r\nHello".getBytes(StandardCharsets.US_ASCII);
        byte[] pdf = "%PDF-1.4\n%fake but starts right\n".getBytes(StandardCharsets.US_ASCII);
        byte[] png = {(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10, 0, 0};

        JsonNode mail = upload(mvc, "C:\\Users\\x\\Offer letter.eml", eml, 200);
        assertThat(mail.get("kind").asText()).isEqualTo("EMAIL");
        assertThat(mail.get("fileName").asText()).isEqualTo("Offer letter.eml");
        assertThat(mail.get("note").asText()).isEqualTo("test note");
        JsonNode doc = upload(mvc, "contract.pdf", pdf, 200);
        JsonNode pic = upload(mvc, "id card.PNG", png, 200);
        assertThat(pic.get("kind").asText()).isEqualTo("IMAGE");

        // the name has to match the contents; other types aren't accepted
        assertThat(upload(mvc, "page.pdf", "<html><script>alert(1)</script>".getBytes(StandardCharsets.UTF_8), 422).toString()).contains("doesn't look like a PDF");
        assertThat(upload(mvc, "tool.exe", new byte[]{'M', 'Z', 0}, 422).toString()).contains(".eml, .msg");

        // without "Files & CVs on profiles" the list and the files are closed
        mvc.perform(get("/api/employees/1/attachments").with(NO_FILES)).andExpect(status().isForbidden());
        // those it is ticked for see the list (newest first) and open the files
        JsonNode list = json.readTree(mvc.perform(get("/api/employees/1/attachments").with(VIEWER)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(list).hasSize(3);
        assertThat(list.get(0).has("data")).isFalse();

        MockHttpServletResponse m = mvc.perform(get("/api/employees/1/attachments/" + mail.get("id").asLong() + "/file").with(VIEWER)).andExpect(status().isOk()).andReturn().getResponse();
        assertThat(m.getHeader("Content-Disposition")).startsWith("attachment");   // e-mails download so Outlook opens them
        assertThat(m.getContentType()).isEqualTo("message/rfc822");
        assertThat(m.getContentAsByteArray()).isEqualTo(eml);
        MockHttpServletResponse p = mvc.perform(get("/api/employees/1/attachments/" + doc.get("id").asLong() + "/file").with(VIEWER)).andExpect(status().isOk()).andReturn().getResponse();
        assertThat(p.getHeader("Content-Disposition")).startsWith("inline");
        assertThat(p.getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(mvc.perform(get("/api/employees/1/attachments/" + doc.get("id").asLong() + "/file?download=true").with(VIEWER)).andReturn()
                .getResponse().getHeader("Content-Disposition")).startsWith("attachment");
        // a file is only reachable through its own person
        mvc.perform(get("/api/employees/2/attachments/" + doc.get("id").asLong() + "/file").with(VIEWER)).andExpect(status().isNotFound());

        // viewers can't add or remove; editors can
        mvc.perform(multipart("/api/employees/1/attachments").file(new MockMultipartFile("file", "x.pdf", "application/pdf", pdf)).with(csrf()).with(VIEWER)).andExpect(status().isForbidden());
        mvc.perform(delete("/api/employees/1/attachments/" + pic.get("id").asLong()).with(csrf()).with(VIEWER)).andExpect(status().isForbidden());
        mvc.perform(put("/api/employees/1/attachments/" + pic.get("id").asLong()).contentType("application/json").content("{\"note\":\"National ID\"}")
                .with(csrf()).with(EDITOR)).andExpect(status().isOk());
        mvc.perform(delete("/api/employees/1/attachments/" + pic.get("id").asLong()).with(csrf()).with(EDITOR)).andExpect(status().isOk());
        assertThat(json.readTree(mvc.perform(get("/api/employees/1/attachments").with(VIEWER)).andReturn().getResponse().getContentAsString())).hasSize(2);
    }

    @Test
    void wordFilesAndOneCaliberCvOnTop() throws Exception {
        MockMvc mvc = mvc();
        String base = "/api/employees/3/attachments";
        byte[] docx = {'P', 'K', 3, 4, 20, 0, 6, 0};
        byte[] doc = {(byte) 0xD0, (byte) 0xCF, 0x11, (byte) 0xE0, (byte) 0xA1, (byte) 0xB1, 0x1A, (byte) 0xE1};
        java.util.function.Function<MockMultipartFile, JsonNode> up = f -> {
            try { return json.readTree(mvc.perform(multipart(base).file(f).with(csrf()).with(EDITOR)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()); }
            catch (Exception ex) { throw new RuntimeException(ex); }
        };
        JsonNode oldCv = up.apply(new MockMultipartFile("file", "CV 2024.doc", "application/msword", doc));
        JsonNode newCv = up.apply(new MockMultipartFile("file", "CV 2026.docx", "application/octet-stream", docx));
        JsonNode mail = up.apply(new MockMultipartFile("file", "intro.eml", "message/rfc822", "From: a@b.test\r\nSubject: hi\r\n\r\nx".getBytes(StandardCharsets.US_ASCII)));
        assertThat(newCv.get("kind").asText()).isEqualTo("WORD");
        assertThat(newCv.get("cv").asBoolean()).isFalse();
        // a renamed text file isn't accepted as Word
        mvc.perform(multipart(base).file(new MockMultipartFile("file", "fake.docx", "x", "hello".getBytes())).with(csrf()).with(EDITOR)).andExpect(status().is(422));
        // Word files download (Word opens them)
        assertThat(mvc.perform(get(base + "/" + newCv.get("id").asLong() + "/file").with(VIEWER)).andReturn().getResponse().getHeader("Content-Disposition")).startsWith("attachment");

        // only one CV: marking the new one unmarks the old one, and the CV is listed first
        mvc.perform(put(base + "/" + oldCv.get("id").asLong() + "/cv").with(csrf()).with(EDITOR)).andExpect(status().isOk());
        mvc.perform(put(base + "/" + newCv.get("id").asLong() + "/cv").with(csrf()).with(VIEWER)).andExpect(status().isForbidden());
        mvc.perform(put(base + "/" + newCv.get("id").asLong() + "/cv").with(csrf()).with(EDITOR)).andExpect(status().isOk());
        JsonNode list = json.readTree(mvc.perform(get(base).with(VIEWER)).andReturn().getResponse().getContentAsString());
        assertThat(list.get(0).get("fileName").asText()).isEqualTo("CV 2026.docx");
        assertThat(list.get(0).get("cv").asBoolean()).isTrue();
        int marked = 0;
        for (JsonNode a : list) if (a.get("cv").asBoolean()) marked++;
        assertThat(marked).isEqualTo(1);
        // an e-mail can't be the CV; the mark can be taken off
        mvc.perform(put(base + "/" + mail.get("id").asLong() + "/cv").with(csrf()).with(EDITOR)).andExpect(status().is(422));
        mvc.perform(delete(base + "/" + newCv.get("id").asLong() + "/cv").with(csrf()).with(EDITOR)).andExpect(status().isOk());
        for (JsonNode a : json.readTree(mvc.perform(get(base).with(VIEWER)).andReturn().getResponse().getContentAsString()))
            assertThat(a.get("cv").asBoolean()).isFalse();
    }
}
