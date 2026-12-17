package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFRun;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.io.ByteArrayOutputStream;
import java.util.EnumSet;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** The caliber CV: read as a resume, shown as a Word preview, and kept from Add candidate. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-resume-cv-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ResumeCvIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;

    @BeforeEach
    void setUp() {
        account("qa-cv-adder", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EMPLOYEES_ADD));
        account("qa-cv-admin", EnumSet.allOf(Permission.class));
    }

    private void account(String name, Set<Permission> perms) {
        if (users.existsByUsername(name)) return;
        AppUser u = new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
        u.setPermissionSet(perms);
        u.setMustChangePassword(false);
        users.save(u);
    }

    private MockMvc as(String name) {
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(name).authorities(new SimpleGrantedAuthority("PERM_SEE_EMPLOYEES")))).build();
    }

    private static byte[] cv() throws Exception {
        try (XWPFDocument d = new XWPFDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            XWPFRun name = d.createParagraph().createRun(); name.setBold(true); name.setText("Hana Fathy");
            d.createParagraph().createRun().setText("Title: Senior Data Engineer");
            d.createParagraph().createRun().setText("8 years of experience building pipelines <fast>");
            d.createParagraph().createRun().setText("Skills: Python, Spark, Airflow, SQL");
            d.createTable(1, 2).getRow(0).getCell(0).setText("2019 - 2024");
            d.write(out);
            return out.toByteArray();
        }
    }

    private JsonNode body(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        return json.readTree(r.andReturn().getResponse().getContentAsString());
    }

    @Test
    void theCaliberCvIsReadShownAndKeptFromAddCandidate() throws Exception {
        MockMvc admin = as("qa-cv-admin"), adder = as("qa-cv-adder");
        byte[] docx = cv();
        long id = body(admin.perform(multipart("/api/employees/3/attachments")
                .file(new MockMultipartFile("file", "hana-cv.docx", "application/octet-stream", docx))).andExpect(status().isOk())).get("id").asLong();

        // read as a resume: what can be applied to the profile
        JsonNode r = body(admin.perform(get("/api/employees/3/attachments/" + id + "/resume")).andExpect(status().isOk()));
        assertThat(r.get("experienceYears").asInt()).isEqualTo(8);
        assertThat(r.get("skills").toString()).contains("Python").contains("Airflow");

        // viewed as HTML (escaped), without downloading
        String html = body(admin.perform(get("/api/employees/3/attachments/" + id + "/word")).andExpect(status().isOk())).get("html").asText();
        assertThat(html).contains("<b>Hana Fathy</b>").contains("&lt;fast&gt;").contains("<table>").doesNotContain("<fast>");

        // Add candidate: someone who only adds candidates keeps the resume as the caliber CV, once
        adder.perform(multipart("/api/employees/4/attachments").file(new MockMultipartFile("file", "x.docx", "application/octet-stream", docx)))
                .andExpect(status().isForbidden());
        JsonNode kept = body(adder.perform(multipart("/api/employees/4/attachments/resume-cv")
                .file(new MockMultipartFile("file", "hana-cv.docx", "application/octet-stream", docx))).andExpect(status().isOk()));
        assertThat(kept.get("cv").asBoolean()).isTrue();
        adder.perform(multipart("/api/employees/4/attachments/resume-cv")
                .file(new MockMultipartFile("file", "again.docx", "application/octet-stream", docx))).andExpect(status().is(422));
    }
}
