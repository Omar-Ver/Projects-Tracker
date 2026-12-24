package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.LocalDate;
import java.time.YearMonth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** End-to-end API tests against the seeded demo data (in-memory H2). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class WorkflowIntegrationTest {

    @Autowired com.poms.service.ClockService clock;
    @Autowired WebApplicationContext context;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ObjectMapper json;
    MockMvc mvc;

    /** Every request runs as a signed-in administrator with a valid CSRF token. */
    @BeforeEach
    void signedInAsAdmin() {
        if (!users.existsByUsername("qa-admin")) {
            AppUser u = new AppUser("qa-admin", "QA Admin", encoder.encode("qa-admin-1"), UserRole.ADMIN);
            u.setMustChangePassword(false);
            users.save(u);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-admin").roles("ADMIN")))
                .build();
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    /** Deletes the invoices issued for a month (a PO is invoiced once a month, and an invoiced PO is left out of the draft). */
    private void clearInvoices(YearMonth ym) throws Exception {
        for (JsonNode i : fetch("/api/invoices"))
            if (i.get("year").asInt() == ym.getYear() && i.get("month").asInt() == ym.getMonthValue())
                mvc.perform(delete("/api/invoices/" + i.get("id").asLong())).andExpect(status().isNoContent());
    }

    private long employeePk(String code) throws Exception {
        for (JsonNode n : fetch("/api/employees?q=" + code)) if (n.get("employeeId").asText().equals(code)) return n.get("id").asLong();
        throw new AssertionError(code + " not found");
    }

    private long freeLineItem(String description) throws Exception {
        for (JsonNode o : fetch("/api/allocation-options"))
            if (o.get("type").asText().equals("LINE_ITEM") && o.get("description").asText().equals(description)) return o.get("lineItemId").asLong();
        throw new AssertionError("no free slot for " + description);
    }

    @Test @Order(1)
    void duplicateEmailAndPhoneAreRejectedEvenAcrossFormatting() throws Exception {
        JsonNode r = json.readTree(mvc.perform(get("/api/employees/check-unique")
                        .param("employeeId", "emp-1001")
                        .param("email", " SARAH.MITCHELL@example.com")
                        .param("phone", "+1-555-010-6006"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(r.get("available").asBoolean()).isFalse();
        assertThat(r.get("conflicts").get("employeeId").asText()).contains("EMP-1001");
        assertThat(r.get("conflicts").get("email").asText()).contains("EMP-1001");
        // Michael Brown is RESIGNED - his phone still cannot be re-used
        assertThat(r.get("conflicts").get("phone").asText()).contains("EMP-1006").contains("Resigned");
    }

    @Test @Order(2)
    void onboardingRequiresPoAllocation() throws Exception {
        String body = """
            {"autoGenerateId":true,"fullName":"No Po","email":"no.po@example.com","phone":"+1 555 999 0001",
             "role":"Tester","hireDate":"%s"}""".formatted(LocalDate.now());
        mvc.perform(post("/api/employees").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.fieldErrors.allocation").exists());
    }

    @Test @Order(3)
    void onboardingCreatesEmployeeWithAutoIdAndDuplicateIsBlocked() throws Exception {
        long line = freeLineItem("Senior Java Developer");
        String body = """
            {"autoGenerateId":true,"fullName":"Nina Patel","email":"Nina.Patel@Example.com","phone":"+1 (555) 777-1234",
             "role":"Senior Java Developer","hireDate":"%s","lineItemId":%d,"additionalHeadcount":true}""".formatted(LocalDate.now(), line);
        mvc.perform(post("/api/employees").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.employeeId").value("EMP-1011"))
                .andExpect(jsonPath("$.status").value("HIRED"))
                .andExpect(jsonPath("$.currentAssignment.lineItemId").value(line));

        String dup = body.replace("Nina Patel", "Someone Else");
        mvc.perform(post("/api/employees").contentType(MediaType.APPLICATION_JSON).content(dup))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.fieldErrors.email").exists())
                .andExpect(jsonPath("$.fieldErrors.phone").exists());
    }

    @Test @Order(4)
    void settingLwdMovesToResigningAndCreatesVacancyThenJobResigns() throws Exception {
        long id = employeePk("EMP-1002");
        LocalDate lwd = LocalDate.now().plusDays(5);
        mvc.perform(put("/api/employees/" + id + "/last-working-day").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"lastWorkingDay\":\"" + lwd + "\",\"requireReplacement\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.employee.status").value("RESIGNING"))
                .andExpect(jsonPath("$.vacancyCreated.status").value("OPEN"))
                .andExpect(jsonPath("$.vacancyCreated.poNumber").exists());

        // Day after LWD -> RESIGNED, assignment moves to history, vacancy stays open
        mvc.perform(put("/api/system/date").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"date\":\"" + lwd.plusDays(1) + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.lifecycle.resignedEmployeeIds[?(@ == 'EMP-1002')]").exists());
        // only shown to whoever simulates; it happens when the day really comes
        assertThat(fetch("/api/employees/" + id).get("status").asText()).isEqualTo("RESIGNING");
        mvc.perform(delete("/api/system/date")).andExpect(status().isOk());
        TestDate.set(clock, lwd.plusDays(1));
        JsonNode emp = fetch("/api/employees/" + id);
        assertThat(emp.get("status").asText()).isEqualTo("RESIGNED");
        assertThat(emp.get("currentAssignment").isNull()).isTrue();
        assertThat(emp.get("poHistory").get(0).get("endDate").asText()).isEqualTo(lwd.toString());

        // A clock set back restores RESIGNING (state is a function of the date)
        TestDate.reset(clock);
        assertThat(fetch("/api/employees/" + id).get("status").asText()).isEqualTo("RESIGNING");
    }

    @Test @Order(5)
    void removingLwdRevertsToHiredAndRemovesVacancy() throws Exception {
        long id = employeePk("EMP-1002");
        mvc.perform(put("/api/employees/" + id + "/last-working-day").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"lastWorkingDay\":null}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.employee.status").value("HIRED"))
                .andExpect(jsonPath("$.employee.vacanciesCreated.length()").value(0));   // the unfilled replacement vacancy is removed
    }

    @Test @Order(6)
    void invoiceShowsHandoverWithProRata() throws Exception {
        YearMonth prev = YearMonth.now().minusMonths(1);
        JsonNode inv = fetch("/api/invoices/preview?year=" + prev.getYear() + "&month=" + prev.getMonthValue());
        JsonNode olivia = null, lucas = null;
        for (JsonNode l : inv.get("lines")) {
            if (l.get("employeeId").asText().equals("EMP-1009")) olivia = l;
            if (l.get("employeeId").asText().equals("EMP-1010")) lucas = l;
        }
        assertThat(olivia).isNotNull();
        assertThat(lucas).isNotNull();
        int days = prev.lengthOfMonth();
        assertThat(olivia.get("activeDays").asInt()).isEqualTo(10);
        assertThat(lucas.get("activeDays").asInt()).isEqualTo(days - 13);
        assertThat(olivia.get("note").asText()).contains("Backfill handover");
        assertThat(olivia.get("amount").decimalValue())
                .isEqualByComparingTo(new java.math.BigDecimal("7500").multiply(java.math.BigDecimal.TEN)
                        .divide(java.math.BigDecimal.valueOf(days), 2, java.math.RoundingMode.HALF_UP));

        MvcResult csv = mvc.perform(get("/api/invoices/preview/export?format=csv&year=" + prev.getYear() + "&month=" + prev.getMonthValue()))
                .andExpect(status().isOk()).andReturn();
        assertThat(csv.getResponse().getContentAsString()).contains("EMP-1009").contains("EMP-1010");
        mvc.perform(get("/api/invoices/preview/export?format=xlsx&year=" + prev.getYear() + "&month=" + prev.getMonthValue()))
                .andExpect(status().isOk());

        // several POs at once, and by SPOC
        String ym = "year=" + prev.getYear() + "&month=" + prev.getMonthValue();
        JsonNode everything = fetch("/api/invoices/preview?" + ym);
        java.util.List<String> poList = new java.util.ArrayList<>();
        for (JsonNode l : everything.get("lines")) if (!poList.contains(l.get("poNumber").asText())) poList.add(l.get("poNumber").asText());
        java.util.List<String> two = poList.subList(0, Math.min(2, poList.size()));
        JsonNode some = fetch("/api/invoices/preview?" + ym + "&poNumbers=" + String.join("&poNumbers=", two));
        assertThat(some.get("lines").size()).isPositive();
        java.math.BigDecimal expected = java.math.BigDecimal.ZERO;
        for (JsonNode l : everything.get("lines")) if (two.contains(l.get("poNumber").asText())) expected = expected.add(l.get("amount").decimalValue());
        assertThat(some.get("total").decimalValue()).isEqualByComparingTo(expected);
        for (JsonNode l : some.get("lines")) assertThat(two).contains(l.get("poNumber").asText());
        assertThat(fetch("/api/invoices/preview?" + ym + "&spocs=Nobody%20Like%20This").get("lines").size()).isZero();
        String spoc = null, spocPo = null;
        for (JsonNode po : fetch("/api/purchase-orders"))
            if (po.hasNonNull("spocName") && !po.get("spocName").asText().isBlank() && poList.contains(po.get("poNumber").asText())) { spoc = po.get("spocName").asText(); spocPo = po.get("poNumber").asText(); break; }
        if (spoc != null) {
            JsonNode bySpoc = fetch("/api/invoices/preview?" + ym + "&spocs=" + java.net.URLEncoder.encode(spoc.toLowerCase(), java.nio.charset.StandardCharsets.UTF_8));
            java.util.Set<String> spocPos = new java.util.HashSet<>();
            bySpoc.get("lines").forEach(l -> spocPos.add(l.get("poNumber").asText()));
            assertThat(spocPos).contains(spocPo);
        }

        // client billing sheet: one tab per PO, company + month on top, two-row header, total under the last column
        byte[] sheetBytes = mvc.perform(get("/api/invoices/preview/export?format=sheet&year=" + prev.getYear() + "&month=" + prev.getMonthValue()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (var wb = new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(sheetBytes))) {
            assertThat(wb.getNumberOfSheets()).isGreaterThanOrEqualTo(1);
            var sh = wb.getSheetAt(0);
            String tag = "Vf-" + prev.getMonth().getDisplayName(java.time.format.TextStyle.SHORT, java.util.Locale.ENGLISH) + "." + String.format("%02d", prev.getYear() % 100);
            assertThat(sh.getSheetName()).startsWith(tag);
            assertThat(sh.getRow(1).getCell(0).getStringCellValue()).isEqualTo("Month");
            assertThat(sh.getRow(1).getCell(1).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(prev.atEndOfMonth());
            assertThat(sh.getRow(3).getCell(0).getStringCellValue()).isEqualTo("PO No.");
            assertThat(sh.getRow(3).getCell(9).getStringCellValue()).isEqualTo("Net Pay For The Period");
            int last = sh.getLastRowNum();
            assertThat(sh.getRow(last).getCell(9).getCellFormula()).startsWith("SUM(J6:");
            // the total is stored with its result, so viewers that don't recalculate still show it
            double sum = 0;
            for (int i = 5; i < last; i++) sum += sh.getRow(i).getCell(9).getNumericCellValue();
            assertThat(sh.getRow(last).getCell(9).getNumericCellValue()).isEqualTo(sum, org.assertj.core.data.Offset.offset(0.005));
            assertThat(sum).isPositive();
            assertThat(sh.getRow(last).getCell(8).getStringCellValue()).isEqualTo("Total");
            StringBuilder all = new StringBuilder();
            for (var s : wb) for (var r : s) for (var c : r) all.append(c).append('|');
            assertThat(all.toString()).contains("EMP-1010").contains("EMP-1009").contains("Working Days");
        }

        mvc.perform(post("/api/invoices").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"year\":" + prev.getYear() + ",\"month\":" + prev.getMonthValue() + "}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.summary.invoiceNumber").value(org.hamcrest.Matchers.startsWith("INV-")));
    }

    @Test @Order(7)
    void dashboardRecalculatesForFilter() throws Exception {
        JsonNode all = fetch("/api/dashboard");
        String po = all.get("purchaseOrders").get(0).get("poNumber").asText();
        JsonNode one = fetch("/api/dashboard?poNumber=" + po);
        assertThat(one.get("filtered").asBoolean()).isTrue();
        assertThat(one.get("totals").get("poCount").asInt()).isEqualTo(1);
        assertThat(one.get("totals").get("metrics").get("totalValue").decimalValue())
                .isLessThan(all.get("totals").get("metrics").get("totalValue").decimalValue());
        JsonNode vacant = fetch("/api/dashboard?status=VACANT");
        assertThat(vacant.get("totals").get("metrics").get("openVacancies").asInt()).isGreaterThan(0);
    }

    @Test @Order(8)
    void resumeParserExtractsFieldsAndFlagsConflicts() throws Exception {
        String text = """
            Jordan Reyes
            Senior Java Developer
            jordan.reyes@example.com | +1 (555) 010-1001
            8+ years of experience building Java, Spring Boot and Kafka services on AWS.
            Skills: Java, Spring Boot, Docker, Kubernetes
            """;
        MockMultipartFile file = new MockMultipartFile("file", "resume.txt", "text/plain", text.getBytes());
        mvc.perform(multipart("/api/resumes/parse").file(file))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fullName").value("Jordan Reyes"))
                .andExpect(jsonPath("$.email").value("jordan.reyes@example.com"))
                .andExpect(jsonPath("$.role").value("Senior Java Developer"))
                .andExpect(jsonPath("$.experienceYears").value(8))
                .andExpect(jsonPath("$.conflicts.phone").exists()); // Sarah Mitchell's number
    }

    @Test @Order(9)
    void unusedPoCanBeEditedAndDeletedButStaffedPoCannot() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        String create = """
            {"poNumber":"PO-TEST-DEL","projectId":%d,"startDate":"2026-01-01","endDate":"2026-12-31",
             "lineItems":[{"lineNumber":"10","description":"Analyst","monthlyRate":5000,"headcount":2},
                          {"lineNumber":"20","description":"Tester","monthlyRate":4000,"headcount":1}]}""".formatted(projectId);
        JsonNode po = json.readTree(mvc.perform(post("/api/purchase-orders").contentType(MediaType.APPLICATION_JSON).content(create))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        long poId = po.get("id").asLong();
        long line20 = po.get("lineItems").get(1).get("id").asLong();

        // edit the header and a line, then delete that line
        mvc.perform(put("/api/purchase-orders/" + poId).contentType(MediaType.APPLICATION_JSON).content("""
                {"poNumber":"PO-TEST-DEL2","projectId":%d,"startDate":"2026-02-01","endDate":"2026-12-31","currency":"EUR"}""".formatted(projectId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.poNumber").value("PO-TEST-DEL2"))
                .andExpect(jsonPath("$.currency").value("EUR"));
        mvc.perform(put("/api/purchase-orders/" + poId + "/line-items/" + line20).contentType(MediaType.APPLICATION_JSON).content("""
                {"lineNumber":"20","description":"Senior Tester","monthlyRate":4500,"headcount":3,"allocatedAmount":100000}"""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.lineItems[1].headcount").value(3));
        mvc.perform(delete("/api/purchase-orders/" + poId + "/line-items/" + line20))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.lineItems.length()").value(1));
        mvc.perform(delete("/api/purchase-orders/" + poId)).andExpect(status().isNoContent());

        // a PO with employee history is protected
        long staffed = fetch("/api/purchase-orders").get(0).get("id").asLong();
        mvc.perform(delete("/api/purchase-orders/" + staffed))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("Close it instead")));
        // and so is a project that still has POs
        mvc.perform(delete("/api/projects/" + projectId)).andExpect(status().isUnprocessableEntity());
    }

    @Test @Order(10)
    void mistakenEmployeeCanBeDeletedButInvoicedEmployeeCannot() throws Exception {
        long nina = employeePk("EMP-1011"); // onboarded in test 3, never invoiced
        mvc.perform(delete("/api/employees/" + nina)).andExpect(status().isNoContent());
        mvc.perform(get("/api/employees/" + nina)).andExpect(status().isNotFound());
        JsonNode free = fetch("/api/employees/check-unique?email=nina.patel@example.com");
        assertThat(free.get("available").asBoolean()).isTrue();

        long olivia = employeePk("EMP-1009"); // on the invoice issued in test 6
        mvc.perform(delete("/api/employees/" + olivia))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("issued invoice")));

        JsonNode log = fetch("/api/audit?limit=50");
        boolean recorded = false;
        for (JsonNode a : log) if (a.get("action").asText().equals("EMPLOYEE_DELETED") && a.get("entityRef").asText().equals("EMP-1011")) recorded = true;
        assertThat(recorded).isTrue();
    }

    @Test @Order(11)
    void settingsChangeNumberingAndBranding() throws Exception {
        JsonNode s = fetch("/api/settings");
        assertThat(s.get("employeeIdPrefix").asText()).isEqualTo("EMP-");
        mvc.perform(put("/api/settings").contentType(MediaType.APPLICATION_JSON).content("""
                {"companyName":"Acme Staffing","companyAddress":"1 Main St","logoDataUrl":"","brandColor":"teal",
                 "currency":"eur","locale":"en-GB","employeeIdPrefix":"stf-","invoicePrefix":"BILL-",
                 "invoiceFooter":"Payment within 30 days","dateSimulationEnabled":true,
                 "legalName":"Acme Staffing Services LLC"}"""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.legalName").value("Acme Staffing Services LLC"))
                .andExpect(jsonPath("$.currency").value("EUR"))
                .andExpect(jsonPath("$.employeeIdPrefix").value("STF-"));
        assertThat(fetch("/api/employees/next-id").get("employeeId").asText()).isEqualTo("STF-1001");
        assertThat(fetch("/api/settings/public").get("companyName").asText()).isEqualTo("Acme Staffing");

        mvc.perform(put("/api/settings").contentType(MediaType.APPLICATION_JSON).content("""
                {"companyName":"","brandColor":"pink","currency":"XX","locale":"en-US","employeeIdPrefix":"EMP-",
                 "invoicePrefix":"INV-","dateSimulationEnabled":true}"""))
                .andExpect(status().isBadRequest());

        YearMonth prev = YearMonth.now().minusMonths(1);
        clearInvoices(prev);   // a PO is invoiced once a month
        mvc.perform(post("/api/invoices").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"year\":" + prev.getYear() + ",\"month\":" + prev.getMonthValue() + "}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.summary.invoiceNumber").value(org.hamcrest.Matchers.startsWith("BILL-")));
    }

    @Test @Order(12)
    void poStartDateAndReallocationDateSplitTheInvoice() throws Exception {
        YearMonth prev = YearMonth.now().minusMonths(1);
        clearInvoices(prev);   // invoiced POs are left out of the draft
        // two free line items on POs that cover the whole previous month
        java.util.Map<String, LocalDate> poStart = new java.util.HashMap<>();
        for (JsonNode po : fetch("/api/purchase-orders")) poStart.put(po.get("poNumber").asText(), LocalDate.parse(po.get("startDate").asText()));
        java.util.List<Long> free = new java.util.ArrayList<>();
        for (JsonNode o : fetch("/api/allocation-options"))
            if (o.get("type").asText().equals("LINE_ITEM") && !poStart.get(o.get("poNumber").asText()).isAfter(prev.atDay(1))
                    && !free.contains(o.get("lineItemId").asLong())) free.add(o.get("lineItemId").asLong());
        assertThat(free).hasSizeGreaterThanOrEqualTo(2);

        // hired on the 1st, but billed on the PO only from the 5th
        String body = """
            {"autoGenerateId":true,"fullName":"Rami Saleh","email":"rami.saleh@example.com","phone":"+1 555 333 4444",
             "role":"Consultant","hireDate":"%s","poStartDate":"%s","lineItemId":%d,"additionalHeadcount":true}"""
                .formatted(prev.atDay(1), prev.atDay(5), free.get(0));

        // a PO start before the hire date is refused
        mvc.perform(post("/api/employees").contentType(MediaType.APPLICATION_JSON).content(body
                        .replace("\"poStartDate\":\"" + prev.atDay(5), "\"poStartDate\":\"" + prev.atDay(1).minusDays(3))))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.fieldErrors.poStartDate").exists());

        JsonNode emp = json.readTree(mvc.perform(post("/api/employees").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.currentAssignment.startDate").value(prev.atDay(5).toString()))
                .andReturn().getResponse().getContentAsString());
        long id = emp.get("id").asLong();
        String code = emp.get("employeeId").asText();

        // re-allocated to another PO line on the 20th, with a new salary (by someone who may see salaries)
        var admin = org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user("qa-admin")
                .authorities(new org.springframework.security.core.authority.SimpleGrantedAuthority("PERM_ADMIN"));
        mvc.perform(post("/api/employees/" + id + "/transfer").with(admin).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"lineItemId\":" + free.get(1) + ",\"effectiveDate\":\"" + prev.atDay(20) + "\",\"newSalary\":31500}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.currentAssignment.startDate").value(prev.atDay(20).toString()))
                .andExpect(jsonPath("$.poHistory[0].endDate").value(prev.atDay(19).toString()))
                .andExpect(jsonPath("$.monthlySalary").value(31500));
        boolean salaryNoted = false;
        for (JsonNode h : fetch("/api/history?type=Employee&id=" + id))
            if (h.get("action").asText().equals("EMPLOYEE_TRANSFERRED") && h.toString().contains("31500")) salaryNoted = true;
        assertThat(salaryNoted).isTrue();

        // the month's invoice bills each PO only for its own days
        JsonNode inv = fetch("/api/invoices/preview?year=" + prev.getYear() + "&month=" + prev.getMonthValue());
        java.util.List<Integer> days = new java.util.ArrayList<>();
        for (JsonNode l : inv.get("lines")) if (l.get("employeeId").asText().equals(code)) days.add(l.get("activeDays").asInt());
        assertThat(days).containsExactlyInAnyOrder(15, prev.lengthOfMonth() - 19);

        // and the employee's change history shows both steps
        java.util.List<String> actions = new java.util.ArrayList<>();
        for (JsonNode h : fetch("/api/history?type=Employee&id=" + id)) actions.add(h.get("action").asText());
        assertThat(actions).contains("EMPLOYEE_ONBOARDED", "EMPLOYEE_TRANSFERRED");
    }
}
