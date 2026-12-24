package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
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

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Blank import sheets, and updating people from a sheet whose columns the admin maps. Made-up data. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-people-sheet-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class PeopleSheetIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ObjectMapper json;
    MockMvc mvc;

    @BeforeEach
    void signedInAsAdmin() {
        if (!users.existsByUsername("qa-people-sheet")) {
            AppUser u = new AppUser("qa-people-sheet", "QA", encoder.encode("qa-people-sheet-1"), UserRole.ADMIN);
            u.setMustChangePassword(false);
            users.save(u);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-people-sheet").authorities(
                        new SimpleGrantedAuthority("PERM_ADMIN"), new SimpleGrantedAuthority("PERM_EMPLOYEES"),
                        new SimpleGrantedAuthority("PERM_EDIT_NAME_ID"), new SimpleGrantedAuthority("PERM_EDIT_CONTACTS"), new SimpleGrantedAuthority("PERM_EDIT_HR"), new SimpleGrantedAuthority("PERM_EDIT_SKILLS"), new SimpleGrantedAuthority("PERM_EDIT_SALARY"), new SimpleGrantedAuthority("PERM_EDIT_BUDGET"), new SimpleGrantedAuthority("PERM_BULK_EDIT"), new SimpleGrantedAuthority("PERM_EMPLOYEE_FILES"), new SimpleGrantedAuthority("PERM_PAST_PO_WORK"), new SimpleGrantedAuthority("PERM_REWARDS_EDIT"), new SimpleGrantedAuthority("PERM_PO_EDIT"), new SimpleGrantedAuthority("PERM_PO_LINES"), new SimpleGrantedAuthority("PERM_PO_PRICES"), new SimpleGrantedAuthority("PERM_POSITIONS"), new SimpleGrantedAuthority("PERM_POSITION_PO"), new SimpleGrantedAuthority("PERM_SPOC_DIRECTORY"),
                        new SimpleGrantedAuthority("PERM_TEAMS"))))
                .build();
    }

    private static byte[] sheet(String name, Object[]... rows) throws Exception {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet s = wb.createSheet(name);
            for (int r = 0; r < rows.length; r++) {
                Row x = s.createRow(r);
                for (int i = 0; i < rows[r].length; i++) {
                    Object v = rows[r][i];
                    if (v instanceof String str) x.createCell(i).setCellValue(str);
                    else if (v instanceof Double d) x.createCell(i).setCellValue(d);
                    else if (v instanceof LocalDate d) x.createCell(i).setCellValue(d);
                }
            }
            wb.write(out);
            return out.toByteArray();
        }
    }

    private static MockMultipartFile file(byte[] bytes) {
        return new MockMultipartFile("file", "people.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes);
    }

    private JsonNode post(String url, byte[] bytes, Map<String, String> params, int status) throws Exception {
        var req = multipart(url).file(file(bytes));
        params.forEach(req::param);
        return json.readTree(mvc.perform(req).andExpect(status().is(status)).andReturn().getResponse().getContentAsString());
    }

    private JsonNode person(String code) throws Exception {
        for (JsonNode n : json.readTree(mvc.perform(get("/api/employees")).andReturn().getResponse().getContentAsString()))
            if (n.get("employeeId").asText().equals(code))
                return json.readTree(mvc.perform(get("/api/employees/" + n.get("id").asLong())).andReturn().getResponse().getContentAsString());
        throw new AssertionError(code + " not found");
    }

    @Test
    void blankSheetsHaveTheAcceptedHeaders() throws Exception {
        byte[] full = mvc.perform(get("/api/import/template")).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (Workbook wb = WorkbookFactory.create(new ByteArrayInputStream(full))) {
            Row h = wb.getSheetAt(0).getRow(0);
            assertThat(h.getCell(0).getStringCellValue()).isEqualTo("Status");
            assertThat(wb.getSheet("How to fill")).isNotNull();
        }
        // the blank full sheet is accepted by the import (it only has no rows)
        byte[] people = mvc.perform(get("/api/import/template").param("kind", "people")).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        JsonNode cols = post("/api/import/people/columns", people, Map.of(), 200);
        assertThat(cols.get("columns").get(0).get("header").asText()).isEqualTo("HR Code");
        assertThat(cols.get("columns").get(0).get("suggested").asText()).isEqualTo("hr");
        assertThat(cols.get("columns").get(1).get("suggested").asText()).isEqualTo("phone");
        assertThat(cols.get("columns").get(2).get("suggested").asText()).isEqualTo("name");
    }

    @Test
    void peopleAreUpdatedFromMappedColumns() throws Exception {
        // three people, two with the same name, loaded with the HR sheet import
        Object[] head = {"Status", "Project", "Hired Date", "HR Code", "Full Name", "Phone Number", "Email Address", "Title", "Team", "PO", "Line No.", "Unit Price (EGP)"};
        byte[] hr = sheet("Client", head,
                new Object[]{"Joined", "P", LocalDate.of(2025, 1, 1), "7001", "Mona Adel", "01011112222", "mona@example.test", "Dev", "Web", "8800001", "1", 10000d},
                new Object[]{"Joined", "P", LocalDate.of(2025, 1, 1), "7002", "Karim Samy", "01033334444", "karim@example.test", "Dev", null, "8800001", "1", 10000d},
                new Object[]{"Joined", "P", LocalDate.of(2025, 1, 1), "7003", "Karim Samy", "01055556666", null, "QA", null, "8800001", "2", 9000d});
        post("/api/import/excel", hr, Map.of("mode", "replace", "confirm", "REPLACE", "poEndDate", "2027-12-31"), 200);

        // a sheet with its own headers: Mobile | Name | Level | Squad | Mail | Pay
        byte[] upd = sheet("Updates", new Object[]{"Mobile", "Name", "Level", "Squad", "Mail", "Pay"},
                new Object[]{"+201011112222", "Mona Adel", "Senior", "Platform", "karim@example.test", null},
                new Object[]{1033334444d, "Karim Samy", "Junior", null, null, "abc"},
                new Object[]{"01099999999", "Nobody", "Mid"},
                new Object[]{"01011112222", "Mona Adel", "Mid"});
        JsonNode cols = post("/api/import/people/columns", upd, Map.of(), 200);
        assertThat(cols.get("columns").get(0).get("suggested").asText()).isEqualTo("phone");
        assertThat(cols.get("columns").get(4).get("suggested").asText()).isEqualTo("email");
        assertThat(cols.get("dataRows").asInt()).isEqualTo(4);

        String mapping = "{\"0\":\"phone\",\"2\":\"seniority\",\"3\":\"team\",\"4\":\"email\",\"5\":\"monthlySalary\"}";
        // the matching column must be mapped
        post("/api/import/people", upd, Map.of("mapping", "{\"2\":\"seniority\"}", "matchBy", "phone"), 422);

        JsonNode preview = post("/api/import/people", upd, Map.of("mapping", mapping, "matchBy", "phone"), 200);
        assertThat(preview.get("applied").asBoolean()).isFalse();
        assertThat(preview.get("matched").asInt()).isEqualTo(2);
        assertThat(preview.get("fieldsChanged").asInt()).isEqualTo(3);   // Mona: seniority + team; Karim: seniority
        assertThat(preview.get("notFound").toString()).contains("+20 1099999999");
        String w = preview.get("warnings").toString();
        assertThat(w).contains("already belongs to Karim Samy (7002)").contains("isn't a number").contains("already updated from row 2");
        assertThat(person("7001").get("seniority").isNull()).isTrue();   // preview saved nothing

        // matching by a name two people share is refused for that row
        JsonNode byName = post("/api/import/people", upd, Map.of("mapping", "{\"1\":\"name\",\"2\":\"seniority\"}", "matchBy", "name"), 200);
        assertThat(byName.get("warnings").toString()).contains("2 people match full name \\\"Karim Samy\\\"");

        JsonNode done = post("/api/import/people", upd, Map.of("mapping", mapping, "matchBy", "phone", "mode", "apply"), 200);
        assertThat(done.get("applied").asBoolean()).isTrue();
        assertThat(done.get("peopleChanged").asInt()).isEqualTo(2);
        JsonNode mona = person("7001");
        assertThat(mona.get("seniority").asText()).isEqualTo("Senior");
        assertThat(mona.get("team").asText()).isEqualTo("Platform");
        assertThat(mona.get("email").asText()).isEqualTo("mona@example.test");
        assertThat(person("7002").get("seniority").asText()).isEqualTo("Junior");

        // only fill empty fields: Mona's team is kept, Karim's empty team is filled; by HR code this time
        byte[] fill = sheet("Fill", new Object[]{"HR Code", "Team"}, new Object[]{7001d, "Other"}, new Object[]{"7002", "Data"});
        JsonNode filled = post("/api/import/people", fill, Map.of("mapping", "{\"0\":\"hr\",\"1\":\"team\"}", "matchBy", "hr", "onlyEmpty", "true", "mode", "apply"), 200);
        assertThat(filled.get("keptExisting").asInt()).isEqualTo(1);
        assertThat(filled.get("fieldsChanged").asInt()).isEqualTo(1);
        assertThat(person("7001").get("team").asText()).isEqualTo("Platform");
        assertThat(person("7002").get("team").asText()).isEqualTo("Data");
    }
}
