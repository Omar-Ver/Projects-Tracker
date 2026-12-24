package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Excel import (preview + replace) and the re-allocation pop-up flow, on made-up data. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-import-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ExcelImportIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ObjectMapper json;
    MockMvc mvc;

    static final LocalDate TODAY = LocalDate.now();
    static final String[] HEADER = {"Bool", "Status", "Project", "Hired Date", "HR Code", "Full Name", "Short Name", "Phone Number",
            "Email Address", "Expected Salary", "Notice Period", "Position Budget", "Title", "Team", "Replacing",
            "Last Working Day", "Resigned On", "Comment", "Line Item", "PO", "Line No.", "Unit Price (EGP)"};

    @BeforeEach
    void signedInAsAdmin() {
        if (!users.existsByUsername("qa-import")) {
            AppUser u = new AppUser("qa-import", "QA Import", encoder.encode("qa-import-1"), UserRole.ADMIN);
            u.setMustChangePassword(false);
            users.save(u);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-import").authorities(
                        new org.springframework.security.core.authority.SimpleGrantedAuthority("PERM_ADMIN"),
                        new org.springframework.security.core.authority.SimpleGrantedAuthority("PERM_EMPLOYEES"),
                        new org.springframework.security.core.authority.SimpleGrantedAuthority("PERM_PO_EDIT"))))
                .build();
    }

    private static byte[] workbook() throws Exception {
        List<Object[]> rows = new ArrayList<>();
        //                Bool  Status      Project   Hired                  HR      Full name          Short   Phone        Email              Sal    NP  Budget Title          Team      Replacing       LWD                    ResOn Comment   Line item  PO         Line Price
        rows.add(new Object[]{"Yes", "Joined", "Alpha", LocalDate.of(2025, 1, 5), 5001d, "Test Person One", "One", 1011111111d, "one@example.test", 30000d, 30d, 28000d, "Junior Dev", "Backend", null, null, null, "Moved in", "LI_A", 9000001d, 1d, 50000d});
        rows.add(new Object[]{"Yes", "Joined", "Alpha", LocalDate.of(2025, 2, 1), 5002d, "Test Person Two", "Two", 1022222222d, "two@example.test", 31000d, 30d, 28000d, "Junior Dev", "Backend", null, LocalDate.of(2025, 8, 11), null, null, "LI_A", 9000001d, 1d, 50000d});
        rows.add(new Object[]{"Yes", "Resigning", "Alpha", LocalDate.of(2025, 3, 1), 5003d, "Three Leaver", "Three", 1033333333d, "three@example.test", 40000d, 30d, 40000d, "Senior Dev", "Backend", null, TODAY.plusDays(20), TODAY.minusDays(10), null, "LI_B", 9000001d, 2d, 60000d});
        rows.add(new Object[]{"Yes", "Vacant", "Alpha", null, null, null, "CVs Required", null, null, null, null, 40000d, "Senior Dev", null, "Three Leaver", null, null, null, "LI_B", 9000001d, 2d, 60000d});
        rows.add(new Object[]{"No", "NP", "Alpha 2", TODAY.plusDays(30), null, "Newcomer Five", null, 1055555555d, "five@example.test", 25000d, 60d, 27000d, "Tester", "QA", null, null, null, null, "LI_C", 9000001d, 3d, 45000d});
        rows.add(new Object[]{"Yes", "Resigned", "Alpha", LocalDate.of(2024, 1, 1), 5004d, "Old Leaver", null, null, null, null, null, 30000d, "Junior Dev", null, null, LocalDate.of(2024, 12, 31), null, null, "LI_A", 9000001d, 1d, 48000d});
        rows.add(new Object[]{"Yes", "Joined", "Beta", LocalDate.of(2025, 1, 1), 5005d, "Beta Mover", null, 1011111111d, "mover@example.test", 50000d, 30d, 45000d, "Senior Dev", "Web", null, null, null, null, "LI_X", 9000002d, 1d, 70000d});
        rows.add(new Object[]{"Yes", "Vacant", "Beta", null, null, null, "2 | Pending feedback", null, null, null, null, 35000d, "Junior Dev", null, null, null, null, null, "LI_Y", 9000002d, 2d, 52000d});
        rows.add(new Object[]{"Yes", "Vacant", "Gamma", null, null, null, "1", null, null, null, null, 30000d, "Analyst", null, null, null, null, null, null, null, null, null});
        rows.add(new Object[]{"Yes", "Zombie", "Alpha", null, null, "Nobody", null, null, null, null, null, null, "X", null, null, null, null, null, "LI_A", 9000001d, 1d, 50000d});
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet s = wb.createSheet("Test Client");
            Row h = s.createRow(0);
            for (int i = 0; i < HEADER.length; i++) h.createCell(i).setCellValue(HEADER[i]);
            for (int r = 0; r < rows.size(); r++) {
                Row x = s.createRow(r + 1);
                Object[] v = rows.get(r);
                for (int i = 0; i < v.length; i++) {
                    if (v[i] == null) continue;
                    if (v[i] instanceof String str) x.createCell(i).setCellValue(str);
                    else if (v[i] instanceof Double d) x.createCell(i).setCellValue(d);
                    else if (v[i] instanceof LocalDate d) x.createCell(i).setCellValue(d);
                }
            }
            wb.write(out);
            return out.toByteArray();
        }
    }

    private JsonNode upload(Map<String, String> params, int expectedStatus) throws Exception {
        var req = multipart("/api/import/excel").file(new MockMultipartFile("file", "test-sheet.xlsx",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", workbook()));
        params.forEach(req::param);
        String body = mvc.perform(req).andExpect(status().is(expectedStatus)).andReturn().getResponse().getContentAsString();
        return json.readTree(body);
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode employee(String code) throws Exception {
        for (JsonNode n : fetch("/api/employees")) if (n.get("employeeId").asText().equals(code)) return fetch("/api/employees/" + n.get("id").asLong());
        throw new AssertionError(code + " not found");
    }

    @Test
    void previewThenReplaceThenReallocateAcrossProjects() throws Exception {
        // ---- preview changes nothing
        long before = fetch("/api/employees").size();
        JsonNode preview = upload(Map.of("mode", "preview", "poEndDate", TODAY.plusYears(1).toString()), 200);
        assertThat(preview.get("applied").asBoolean()).isFalse();
        assertThat(preview.get("currency").asText()).isEqualTo("EGP");
        assertThat(preview.get("clientName").asText()).isEqualTo("Test Client");
        JsonNode c = preview.get("counts");
        assertThat(c.get("purchaseOrders").asInt()).isEqualTo(2);
        assertThat(c.get("projects").asInt()).isEqualTo(4); // Alpha, Alpha 2 (shares PO 9000001), Beta + Gamma (vacancy without PO)
        assertThat(c.get("active").asInt()).isEqualTo(3);
        assertThat(c.get("upcoming").asInt()).isEqualTo(1);
        assertThat(c.get("resigning").asInt()).isEqualTo(1);
        assertThat(c.get("resigned").asInt()).isEqualTo(1);
        assertThat(c.get("vacant").asInt()).isEqualTo(3); // incl. Gamma's Analyst, kept as "PO missing"
        String warnings = preview.get("warnings").toString();
        assertThat(warnings).contains("Zombie").contains("Test Person Two has status").contains("but a last working day of 2025-08-11 (already passed)").contains("has no PO / line").contains("NEW-R6").contains("Phone +20 1011111111 is used by another employee");
        assertThat(fetch("/api/employees").size()).isEqualTo(before);

        // ---- replace needs the typed confirmation
        upload(Map.of("mode", "replace"), 422);

        JsonNode done = upload(Map.of("mode", "replace", "confirm", "REPLACE", "poEndDate", TODAY.plusYears(1).toString()), 200);
        assertThat(done.get("applied").asBoolean()).isTrue();
        assertThat(fetch("/api/employees").size()).isEqualTo(6);

        // a vacancy without a PO in the sheet is kept on its project, marked "PO missing" and listed for action
        JsonNode gamma = null;
        for (JsonNode v : fetch("/api/vacancies?status=OPEN")) if ("Gamma".equals(v.get("projectName").asText())) gamma = v;
        assertThat(gamma).isNotNull();
        assertThat(gamma.get("poMissing").asBoolean()).isTrue();
        assertThat(gamma.get("poNumber").isNull()).isTrue();
        assertThat(gamma.get("role").asText()).isEqualTo("Analyst");
        assertThat(fetch("/api/actions").get("noPo").toString()).contains("Analyst").contains("Gamma");

        // searching by a number must work although some imported people have no phone (5004 has none)
        JsonNode found = fetch("/api/employees?q=5001");
        assertThat(found.size()).isEqualTo(1);
        assertThat(found.get(0).get("employeeId").asText()).isEqualTo("5001");

        JsonNode one = employee("5001");
        assertThat(one.get("phone").asText()).isEqualTo("+20 1011111111");
        assertThat(one.get("positionBudget").decimalValue()).isEqualByComparingTo("28000");
        assertThat(one.get("monthlySalary").decimalValue()).isEqualByComparingTo("30000");
        assertThat(one.get("shortName").asText()).isEqualTo("One");
        assertThat(one.get("currentAssignment").get("poNumber").asText()).isEqualTo("9000001");
        assertThat(employee("5005").get("phone").isNull()).isTrue();
        assertThat(employee("5003").get("status").asText()).isEqualTo("RESIGNING");
        assertThat(employee("5004").get("status").asText()).isEqualTo("RESIGNED");
        JsonNode newcomer = employee("NEW-R6");
        assertThat(newcomer.get("status").asText()).isEqualTo("WAITING_TO_JOIN");   // hire date still ahead
        assertThat(newcomer.get("systemEmployeeId").asBoolean()).isTrue();          // placeholder NEW-… code
        assertThat(employee("5003").get("systemEmployeeId").asBoolean()).isFalse(); // real HR code from the sheet
        assertThat(newcomer.get("currentAssignment").get("projectName").asText()).isEqualTo("Alpha 2");
        assertThat(newcomer.get("currentAssignment").get("poNumber").asText()).isEqualTo("9000001");
        assertThat(fetch("/api/projects").toString()).contains("\"name\":\"Alpha 2\"");
        String alpha2Invoice = fetch("/api/purchase-orders").toString();
        assertThat(alpha2Invoice).contains("\"sharedProjectNames\":[\"Alpha 2\"]");

        JsonNode open = fetch("/api/vacancies?status=OPEN");
        assertThat(open.size()).isEqualTo(3); // 2 on POs + Gamma's "PO missing" one
        JsonNode replacement = null;
        for (JsonNode v : open) if ("9000001".equals(v.get("poNumber").asText())) replacement = v;
        assertThat(replacement).isNotNull();
        assertThat(replacement.get("vacatedByEmployeeId").asText()).isEqualTo("5003");
        assertThat(replacement.get("positionBudget").decimalValue()).isEqualByComparingTo("40000");

        // ---- re-allocate Beta Mover into the Alpha vacancy (different project), with a backfill on the old line
        long moverPk = employee("5005").get("id").asLong();
        LocalDate move = TODAY.plusDays(5);
        mvc.perform(post("/api/employees/" + moverPk + "/transfer").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("vacancyId", replacement.get("id").asLong(), "effectiveDate", move.toString(),
                                "backfillOldPosition", true, "positionBudget", 46000, "reason", "Client request"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentAssignment.poNumber").value("9000001"))
                .andExpect(jsonPath("$.currentAssignment.startDate").value(move.toString()))
                .andExpect(jsonPath("$.poHistory[0].poNumber").value("9000002"))
                .andExpect(jsonPath("$.poHistory[0].endDate").value(move.minusDays(1).toString()))
                .andExpect(jsonPath("$.positionBudget").value(46000));
        JsonNode history = fetch("/api/history?type=Employee&id=" + moverPk);
        assertThat(history.toString()).contains("project Beta → Alpha").contains("Client request");
        JsonNode openAfter = fetch("/api/vacancies?status=OPEN");
        assertThat(openAfter.size()).isEqualTo(3); // the Alpha one is filled, a backfill opened on 9000002 line 1, Gamma's still waits for a PO
        assertThat(openAfter.toString()).contains("Backfill after re-allocation of 5005");

        // ---- an imported temporary ID can be replaced by the real HR code
        JsonNode nc = employee("NEW-R6");
        mvc.perform(put("/api/employees/" + nc.get("id").asLong()).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("employeeId", "5006", "fullName", "Newcomer Five", "role", "Tester",
                                "hireDate", nc.get("hireDate").asText()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.employeeId").value("5006"));
    }

    @Test
    void invoicePdfIsGeneratedWithAllPages() throws Exception {
        var res = mvc.perform(get("/api/invoices/preview/export").param("year", String.valueOf(TODAY.getYear()))
                        .param("month", String.valueOf(TODAY.getMonthValue())).param("format", "pdf"))
                .andExpect(status().isOk()).andExpect(header().string("Content-Type", "application/pdf")).andReturn().getResponse();
        byte[] pdf = res.getContentAsByteArray();
        assertThat(new String(pdf, 0, 5, java.nio.charset.StandardCharsets.US_ASCII)).isEqualTo("%PDF-");
        try (var doc = org.apache.pdfbox.Loader.loadPDF(pdf)) {
            String text = new org.apache.pdfbox.text.PDFTextStripper().getText(doc);
            assertThat(text).contains("Invoice (draft)").contains("Amount due").contains("Total").contains("Monthly rate").contains("Amount").contains("Page 1 of");
        }
    }
}
