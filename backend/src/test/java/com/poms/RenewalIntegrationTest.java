package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Employee;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.repository.EmployeeRepository;
import com.poms.service.ClockService;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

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

/** Upcoming renewals: who is due, bulk renew, bulk not-renewed (keep / close the position) and the SPOC PDF. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-renewal-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class RenewalIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired EmployeeRepository employees;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-renew")) {
            AppUser a = new AppUser("qa-renew", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-renew").authorities(
                        new SimpleGrantedAuthority("PERM_PO_EDIT"), new SimpleGrantedAuthority("PERM_PO_LINES"), new SimpleGrantedAuthority("PERM_PO_PRICES"), new SimpleGrantedAuthority("PERM_POSITIONS"), new SimpleGrantedAuthority("PERM_POSITION_PO"), new SimpleGrantedAuthority("PERM_SPOC_DIRECTORY"), new SimpleGrantedAuthority("PERM_EMPLOYEES")))).build();
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode send(String url, Object body) throws Exception {
        return json.readTree(mvc.perform(post(url).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private static String month(LocalDate d) { return java.time.YearMonth.from(d).toString(); }

    /** Every row of one view across many months (the list shows one month at a time). */
    private List<JsonNode> allRows(String type) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        LocalDate today = clock.today();
        for (int i = -12; i <= 48; i++)
            for (JsonNode r : fetch("/api/employees/renewals?type=" + type + "&month=" + month(today.plusMonths(i))).get("rows")) out.add(r);
        return out;
    }

    private JsonNode rowFor(JsonNode list, long id) {
        for (JsonNode r : list.get("rows")) if (r.get("id").asLong() == id) return r;
        return null;
    }

    @Test
    void renewTerminateAndPdf() throws Exception {
        LocalDate today = clock.today();
        // POs view: people whose PO ends, listed by the PO end date
        assertThat(fetch("/api/employees/renewals?type=PO").get("type").asText()).isEqualTo("PO");
        assertThat(fetch("/api/employees/renewals").get("month").asText()).isEqualTo(month(today));
        List<JsonNode> onPo = new ArrayList<>();
        for (JsonNode r : allRows("PO")) {
            assertThat(r.get("dueSource").asText()).isEqualTo("PO_END");
            assertThat(r.get("dueDate").asText()).isEqualTo(r.get("poEndDate").asText());
            onPo.add(r);
        }
        assertThat(onPo.size()).isGreaterThanOrEqualTo(3);
        long a = onPo.get(0).get("id").asLong(), b = onPo.get(1).get("id").asLong(), c = onPo.get(2).get("id").asLong();

        // missing contract end dates are filled from hire dates (yearly), never overwriting one already set
        Employee pre = employees.findById(c).orElseThrow();
        pre.setContractEndDate(today.plusDays(200));
        employees.save(pre);
        send("/api/employees/renewals/fill-contract-dates", Map.of());
        assertThat(fetch("/api/employees/renewals").get("withoutDate").asInt()).isZero();
        assertThat(employees.findById(c).orElseThrow().getContractEndDate()).isEqualTo(today.plusDays(200));
        Employee eb0 = employees.findById(b).orElseThrow();
        assertThat(eb0.getContractEndDate()).isEqualTo(com.poms.service.EmployeeService.defaultContractEnd(eb0.getHireDate(), today));
        // Contracts view lists by contract end date only
        for (JsonNode r : allRows("CONTRACT"))
            assertThat(r.get("dueDate").asText()).isEqualTo(r.get("contractEndDate").asText());
        // a contract that ended before the chosen month is counted as overdue, not listed in it
        pre.setContractEndDate(today.minusDays(40));
        employees.save(pre);
        JsonNode thisMonth = fetch("/api/employees/renewals?month=" + month(today));
        assertThat(thisMonth.get("overdueEarlier").asInt()).isGreaterThanOrEqualTo(1);
        assertThat(rowFor(thisMonth, c)).isNull();
        JsonNode lateList = fetch("/api/employees/renewals?overdue=true&month=" + month(today));
        assertThat(lateList.get("overdue").asBoolean()).isTrue();
        assertThat(rowFor(lateList, c)).isNotNull();
        assertThat(lateList.get("rows").size()).isEqualTo(thisMonth.get("overdueEarlier").asInt());
        assertThat(thisMonth.get("activeContracts").asInt()).isLessThanOrEqualTo(thisMonth.get("activePeople").asInt());
        assertThat(rowFor(fetch("/api/employees/renewals?month=" + month(today.minusDays(40))), c)).isNotNull();

        // A: contract ends in 10 days -> in the 30-day list, from the contract date
        Employee ea = employees.findById(a).orElseThrow();
        ea.setContractEndDate(today.plusDays(10));
        employees.save(ea);
        JsonNode soon = rowFor(fetch("/api/employees/renewals?month=" + month(today.plusDays(10))), a);
        assertThat(soon).isNotNull();
        assertThat(soon.get("dueSource").asText()).isEqualTo("CONTRACT");
        assertThat(soon.get("daysLeft").asLong()).isEqualTo(10);

        // renew A for 12 months -> new end date, gone from the 30-day list
        JsonNode renewed = send("/api/employees/renewals/renew", Map.of("employeeIds", List.of(a), "months", 12));
        assertThat(renewed.get("succeeded").asInt()).isEqualTo(1);
        assertThat(employees.findById(a).orElseThrow().getContractEndDate()).isEqualTo(today.plusDays(10).plusMonths(12));
        assertThat(rowFor(fetch("/api/employees/renewals?month=" + month(today.plusDays(10))), a)).isNull();

        // B not renewed, position kept -> open vacancy; C not renewed, position closed -> no vacancy
        LocalDate lwd = today.plusDays(5);
        JsonNode ended = send("/api/employees/renewals/terminate", Map.of("items", List.of(
                Map.of("employeeId", b, "lastWorkingDay", lwd.toString(), "keepPosition", true),
                Map.of("employeeId", c, "lastWorkingDay", lwd.toString(), "keepPosition", false, "reason", "Client reduced the team"))));
        assertThat(ended.get("succeeded").asInt()).isEqualTo(2);
        String codeB = employees.findById(b).orElseThrow().getEmployeeId(), codeC = employees.findById(c).orElseThrow().getEmployeeId();
        boolean vacancyB = false, vacancyC = false;
        for (JsonNode v : fetch("/api/vacancies?status=OPEN")) {
            if (codeB.equals(v.path("vacatedByEmployeeId").asText())) vacancyB = true;
            if (codeC.equals(v.path("vacatedByEmployeeId").asText())) vacancyC = true;
        }
        assertThat(vacancyB).isTrue();
        assertThat(vacancyC).isFalse();
        Employee eb = employees.findById(b).orElseThrow();
        assertThat(eb.getLastWorkingDay()).isEqualTo(lwd);
        assertThat(eb.getResignationReason()).isNotBlank();
        // the reason: the default unless another one was typed; both show as "Contract ending", still counted as resigning
        assertThat(eb.getResignationReason()).isEqualTo("Contract not renewed");
        assertThat(employees.findById(c).orElseThrow().getResignationReason()).isEqualTo("Client reduced the team");
        JsonNode profileC = fetch("/api/employees/" + c);
        assertThat(profileC.get("status").asText()).isEqualTo("RESIGNING");
        assertThat(profileC.get("exitType").asText()).isEqualTo("CONTRACT_END");
        assertThat(employees.findById(c).orElseThrow().statusLabel(today)).isEqualTo("CONTRACT_ENDING");
        boolean inResigning = false;
        for (JsonNode e : fetch("/api/employees?status=RESIGNING")) if (e.get("id").asLong() == c) inResigning = e.get("exitType").asText().equals("CONTRACT_END");
        assertThat(inResigning).isTrue();
        // people leaving are no longer up for renewal, and renewing them is refused per row
        assertThat(allRows("CONTRACT").stream().noneMatch(r -> r.get("id").asLong() == b)).isTrue();
        JsonNode refused = send("/api/employees/renewals/renew", Map.of("employeeIds", List.of(b, a), "newEndDate", today.plusYears(3).toString()));
        assertThat(refused.get("succeeded").asInt()).isEqualTo(1);
        assertThat(refused.get("failed").asInt()).isEqualTo(1);

        // the SPOC renewal list
        byte[] pdf = mvc.perform(get("/api/employees/renewals/pdf?ids=" + a + "&spoc=Jane SPOC"))
                .andExpect(status().isOk()).andExpect(content().contentType(MediaType.APPLICATION_PDF))
                .andReturn().getResponse().getContentAsByteArray();
        try (var doc = Loader.loadPDF(pdf)) {
            String text = new PDFTextStripper().getText(doc);
            assertThat(text).contains("For SPOC: Jane SPOC").contains(ea.getFullName()).contains(ea.getEmployeeId())
                    .contains("Candidate name").contains("HR code").contains("Job title").contains("Team")
                    .contains("Renewal date").contains(java.time.format.DateTimeFormatter.ofPattern("dd MMM yyyy", java.util.Locale.ENGLISH).format(today.plusYears(3)));
        }

        // the same list as an Excel sheet in the HR renewal format
        byte[] xlsx = mvc.perform(get("/api/employees/renewals/xlsx?ids=" + a + "&businessUnit=Business Solutions&department=Offshoring Services&directManager=Jane Manager"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (var wb = new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(xlsx))) {
            var sh = wb.getSheetAt(0);
            List<String> head = new ArrayList<>();
            sh.getRow(0).forEach(cell -> head.add(cell.getStringCellValue()));
            assertThat(head).containsExactly("Project", "HR Code", "Full Name", "Short Name", "Business Unit", "Department",
                    "Team", "Direct Manager", "Title", "Hiring Date", "Contract End Date");
            var row = sh.getRow(1);
            assertThat(row.getCell(1).getStringCellValue()).isEqualTo(ea.getEmployeeId());
            assertThat(row.getCell(2).getStringCellValue()).isEqualTo(ea.getFullName());
            assertThat(row.getCell(4).getStringCellValue()).isEqualTo("Business Solutions");
            assertThat(row.getCell(7).getStringCellValue()).isEqualTo("Jane Manager");
            assertThat(row.getCell(9).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(ea.getHireDate());
            assertThat(row.getCell(10).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(today.plusYears(3));
            assertThat(row.getCell(10).getCellStyle().getDataFormatString()).isEqualTo("d-mmm-yy");
        }

        // grouped by each PO's SPOC: exactly one section per distinct SPOC (people without one share a section)
        java.util.Set<String> spocs = new java.util.HashSet<>();
        StringBuilder ids = new StringBuilder();
        for (JsonNode r : onPo) { spocs.add(r.path("spocName").asText("No SPOC set")); ids.append(ids.isEmpty() ? "" : ",").append(r.get("id").asLong()); }
        byte[] grouped = mvc.perform(get("/api/employees/renewals/pdf?ids=" + ids)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();
        try (var doc = Loader.loadPDF(grouped)) {
            String text = new PDFTextStripper().getText(doc);
            int sections = text.split("Contract renewal list\\R+For SPOC: ", -1).length - 1;
            assertThat(sections).isEqualTo(spocs.size());
        }
    }
}
