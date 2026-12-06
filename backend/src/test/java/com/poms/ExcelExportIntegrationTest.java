package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.io.ByteArrayInputStream;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Excel exports from the Employees page: only with "Excel exports"; selected rows or all, one sheet or per project. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-export-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ExcelExportIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;

    /** A saved user with exactly these permissions (they are read from the database on each request). */
    private MockMvc as(String username, Set<Permission> perms) {
        if (!users.existsByUsername(username)) {
            AppUser u = new AppUser(username, "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
            u.setPermissionSet(perms.isEmpty() ? EnumSet.noneOf(Permission.class) : EnumSet.copyOf(perms));
            u.setMustChangePassword(false);
            users.save(u);
        }
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(username).authorities(
                        perms.stream().map(p -> new SimpleGrantedAuthority(p.authority())).toList()))).build();
    }

    private byte[] export(MockMvc mvc, Map<String, Object> body, int expected) throws Exception {
        return mvc.perform(post("/api/exports/excel").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsByteArray();
    }

    @Test
    void onlyUsersGivenExcelExportsCanDownloadAndTheFileFollowsTheChoices() throws Exception {
        // without the permission: refused, the old selected-people export too
        MockMvc plain = as("qa-no-export", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EMPLOYEES_EDIT));
        export(plain, Map.of("source", "EMPLOYEES"), 403);
        plain.perform(get("/api/employees/export").param("ids", "1")).andExpect(status().isForbidden());

        MockMvc mvc = as("qa-export", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EXPORT_EXCEL));
        JsonNode people = json.readTree(mvc.perform(get("/api/employees")).andReturn().getResponse().getContentAsString());
        assertThat(people.size()).isGreaterThan(2);

        // everyone, one sheet: a header row plus one row per person; no salary column without "Current salary"
        try (Workbook wb = new XSSFWorkbook(new ByteArrayInputStream(export(mvc, Map.of("source", "EMPLOYEES"), 200)))) {
            Sheet s = wb.getSheetAt(0);
            assertThat(s.getLastRowNum()).isEqualTo(people.size());
            List<String> head = new ArrayList<>();
            s.getRow(0).forEach(c -> head.add(c.getStringCellValue()));
            assertThat(head).contains("HR code", "Project", "Contract end").doesNotContain("Current salary", "Email");
        }

        // the selected people only
        long a = people.get(0).get("id").asLong(), b = people.get(1).get("id").asLong();
        try (Workbook wb = new XSSFWorkbook(new ByteArrayInputStream(export(mvc, Map.of("source", "EMPLOYEES", "ids", List.of(a, b)), 200)))) {
            assertThat(wb.getSheetAt(0).getLastRowNum()).isEqualTo(2);
        }

        // one project, one sheet per project: a summary plus that project's sheet
        String project = null;
        for (JsonNode p : people) if (!p.get("projectName").isNull()) { project = p.get("projectName").asText(); break; }
        assertThat(project).isNotNull();
        final String proj = project;
        long inProject = 0;
        for (JsonNode p : people) if (proj.equals(p.get("projectName").asText(null))) inProject++;
        try (Workbook wb = new XSSFWorkbook(new ByteArrayInputStream(export(mvc,
                Map.of("source", "EMPLOYEES", "projects", List.of(proj), "perProject", true), 200)))) {
            assertThat(wb.getNumberOfSheets()).isEqualTo(2);
            assertThat(wb.getSheetName(0)).isEqualTo("Summary");
            assertThat(wb.getSheetAt(1).getLastRowNum()).isEqualTo((int) inProject);
        }

        // vacant positions and upcoming renewals
        try (Workbook wb = new XSSFWorkbook(new ByteArrayInputStream(export(mvc, Map.of("source", "VACANCIES", "status", ""), 200)))) {
            assertThat(wb.getSheetAt(0).getRow(0).getCell(0).getStringCellValue()).isEqualTo("Vacancy #");
        }
        try (Workbook wb = new XSSFWorkbook(new ByteArrayInputStream(export(mvc,
                Map.of("source", "RENEWALS", "months", 12, "includeOverdue", true, "perProject", true), 200)))) {
            assertThat(wb.getSheetName(0)).isEqualTo("Summary");
        }
        export(mvc, Map.of("source", "SOMETHING"), 400);
    }
}
