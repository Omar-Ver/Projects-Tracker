package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Annual increase import (preview, schedule, auto-apply, revert, cancel) and per-line utilization (demo data). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-salary-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class SalaryIncreaseIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc admin, pmo;

    @BeforeEach
    void setUp() {
        for (var u : new Object[][]{{"qa-salary-admin", UserRole.ADMIN}, {"qa-salary-pmo", UserRole.PMO}}) {
            if (!users.existsByUsername((String) u[0])) {
                AppUser a = new AppUser((String) u[0], "QA", encoder.encode("qa-pass-123"), (UserRole) u[1]);
                a.setMustChangePassword(false);
                users.save(a);
            }
        }
        admin = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-salary-admin").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
        pmo = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-salary-pmo").authorities(new SimpleGrantedAuthority("PERM_EMPLOYEES")))).build();
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(admin.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    /** rows: {code, percentValue, percentFormatted?} */
    private static byte[] sheet(List<Object[]> rows) throws Exception {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet s = wb.createSheet("Increases");
            Row h = s.createRow(0);
            h.createCell(0).setCellValue("HR Code");
            h.createCell(1).setCellValue("Increase %");
            CellStyle pct = wb.createCellStyle();
            pct.setDataFormat(wb.createDataFormat().getFormat("0%"));
            for (int i = 0; i < rows.size(); i++) {
                Row r = s.createRow(i + 1);
                Object[] v = rows.get(i);
                r.createCell(0).setCellValue((String) v[0]);
                if (v[1] instanceof String str) r.createCell(1).setCellValue(str);
                else {
                    var c = r.createCell(1);
                    c.setCellValue((Double) v[1]);
                    if (v.length > 2 && Boolean.TRUE.equals(v[2])) c.setCellStyle(pct);
                }
            }
            wb.write(out);
            return out.toByteArray();
        }
    }

    private JsonNode upload(MockMvc mvc, byte[] file, LocalDate date, String mode, int expected) throws Exception {
        String body = mvc.perform(multipart("/api/salary-increases/import")
                        .file(new MockMultipartFile("file", "increases.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", file))
                        .param("effectiveDate", date.toString()).param("mode", mode))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return body.isEmpty() ? null : json.readTree(body);
    }

    private BigDecimal salary(long pk) throws Exception { return fetch("/api/employees/" + pk).get("monthlySalary").decimalValue(); }

    @Test
    void scheduledIncreaseAppliesOnItsDateAndCanBeCancelled() throws Exception {
        List<JsonNode> withSalary = new ArrayList<>();
        for (JsonNode e : fetch("/api/employees?status=HIRED")) {
            JsonNode d = fetch("/api/employees/" + e.get("id").asLong());
            if (!d.get("monthlySalary").isNull() && d.get("lastWorkingDay").isNull()) withSalary.add(d);
        }
        assertThat(withSalary.size()).isGreaterThanOrEqualTo(3);
        JsonNode a = withSalary.get(0), b = withSalary.get(1), c = withSalary.get(2);
        long aPk = a.get("id").asLong(), bPk = b.get("id").asLong(), cPk = c.get("id").asLong();
        BigDecimal aSal = salary(aPk), bSal = salary(bPk);
        LocalDate today = LocalDate.parse(fetch("/api/system/date").get("systemDate").asText());
        LocalDate in60 = today.plusDays(60);

        byte[] file = sheet(List.of(
                new Object[]{a.get("employeeId").asText(), 10d},                 // plain number = 10%
                new Object[]{b.get("employeeId").asText(), 0.05d, true},         // percent-formatted 5%
                new Object[]{c.get("employeeId").asText(), "12.5%"},             // text with %
                new Object[]{"NOPE-999", 10d},                                   // unknown
                new Object[]{a.get("employeeId").asText(), 3d}));                // duplicate

        // not for non-admins
        upload(pmo, file, in60, "preview", 403);

        JsonNode preview = upload(admin, file, in60, "preview", 200);
        assertThat(preview.get("applied").asBoolean()).isFalse();
        assertThat(preview.get("scheduled").asBoolean()).isTrue();
        assertThat(preview.get("ready").asInt()).isEqualTo(3);
        assertThat(preview.get("skipped").asInt()).isEqualTo(2);
        assertThat(preview.toString()).contains("HR code not found").contains("Listed twice");
        JsonNode rowA = preview.get("rows").get(0);
        assertThat(rowA.get("pct").decimalValue()).isEqualByComparingTo("10");
        assertThat(rowA.get("newSalary").decimalValue()).isEqualByComparingTo(aSal.multiply(new BigDecimal("1.10")).setScale(2, java.math.RoundingMode.HALF_UP));
        assertThat(preview.get("rows").get(1).get("pct").decimalValue()).isEqualByComparingTo("5");
        assertThat(preview.get("rows").get(2).get("pct").decimalValue()).isEqualByComparingTo("12.5");
        assertThat(salary(aPk)).isEqualByComparingTo(aSal);   // preview changes nothing

        JsonNode applied = upload(admin, file, in60, "apply", 200);
        assertThat(applied.get("batchId").asText()).startsWith("INC-");
        assertThat(salary(aPk)).isEqualByComparingTo(aSal);   // still scheduled
        assertThat(fetch("/api/salary-increases").size()).isEqualTo(3);
        assertThat(fetch("/api/employees/" + aPk + "/salary-changes").get(0).get("status").asText()).isEqualTo("SCHEDULED");
        // the same date again is refused per person
        assertThat(upload(admin, file, in60, "preview", 200).get("ready").asInt()).isZero();

        // cancel one person's scheduled increase
        long cChange = fetch("/api/employees/" + cPk + "/salary-changes").get(0).get("id").asLong();
        admin.perform(post("/api/salary-increases/cancel").param("id", String.valueOf(cChange))).andExpect(status().isOk());

        // the effective date arrives (date simulator runs the daily job)
        admin.perform(put("/api/system/date").contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + in60 + "\"}")).andExpect(status().isOk());
        assertThat(salary(aPk)).isEqualByComparingTo(aSal.multiply(new BigDecimal("1.10")).setScale(2, java.math.RoundingMode.HALF_UP));
        assertThat(salary(bPk)).isEqualByComparingTo(bSal.multiply(new BigDecimal("1.05")).setScale(2, java.math.RoundingMode.HALF_UP));
        assertThat(fetch("/api/employees/" + aPk + "/salary-changes").get(0).get("status").asText()).isEqualTo("APPLIED");
        assertThat(fetch("/api/history?type=Employee&id=" + aPk).toString()).contains("SALARY_INCREASED");

        // moving the date back un-applies it
        admin.perform(delete("/api/system/date")).andExpect(status().isOk());
        assertThat(salary(aPk)).isEqualByComparingTo(aSal);
        assertThat(fetch("/api/employees/" + aPk + "/salary-changes").get(0).get("status").asText()).isEqualTo("SCHEDULED");

        // cancel the rest of the batch
        admin.perform(post("/api/salary-increases/cancel").param("batch", applied.get("batchId").asText())).andExpect(status().isOk());
        assertThat(fetch("/api/salary-increases").size()).isZero();

        // effective today = applied immediately
        upload(admin, sheet(List.<Object[]>of(new Object[]{a.get("employeeId").asText(), 2d})), today, "apply", 200);
        assertThat(salary(aPk)).isEqualByComparingTo(aSal.multiply(new BigDecimal("1.02")).setScale(2, java.math.RoundingMode.HALF_UP));
    }

    @Test
    void eachLineShowsWhoUsedItAndTheirShare() throws Exception {
        JsonNode dash = fetch("/api/dashboard");
        boolean checked = false;
        for (JsonNode po : dash.get("purchaseOrders")) {
            for (JsonNode li : po.get("lineItems")) {
                JsonNode usersOnLine = li.get("users");
                if (usersOnLine.isEmpty()) continue;
                BigDecimal sum = BigDecimal.ZERO;
                double share = 0;
                for (JsonNode u : usersOnLine) {
                    sum = sum.add(u.get("utilized").decimalValue());
                    share += u.get("shareOfUtilizedPct").asDouble();
                    // nothing used yet = 0%, never 100%
                    if (u.get("utilized").decimalValue().signum() == 0) assertThat(u.get("shareOfUtilizedPct").asDouble()).isZero();
                }
                assertThat(sum).isEqualByComparingTo(li.get("metrics").get("utilized").decimalValue());
                // shares are of the line's budget, so together they equal the line's utilisation
                double linePct = li.get("metrics").get("utilizationPct").asDouble();
                assertThat(share).isBetween(linePct - 0.1 * usersOnLine.size() - 0.05, linePct + 0.1 * usersOnLine.size() + 0.05);
                assertThat(usersOnLine.get(0).has("employeeId")).isTrue();
                checked = true;
            }
        }
        assertThat(checked).isTrue();
    }

    @Test
    void aSalaryChangeIsScheduledFromAMonthOnTheProfile() throws Exception {
        long pk = 2;   // working, with a salary (someone leaving before the month is refused)
        BigDecimal before = salary(pk);
        LocalDate today = LocalDate.parse(fetch("/api/system/date").get("systemDate").asText());
        LocalDate from = today.plusMonths(2).withDayOfMonth(1);
        String body = "{\"effectiveDate\":\"" + from.plusDays(9) + "\",\"newSalary\":" + before.add(new BigDecimal("1234")) + ",\"note\":\"Promotion\"}";
        JsonNode ch = json.readTree(admin.perform(post("/api/employees/" + pk + "/salary-changes").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(ch.get("effectiveDate").asText()).isEqualTo(from.toString());        // the first of the month
        assertThat(ch.get("status").asText()).isEqualTo("SCHEDULED");
        assertThat(salary(pk)).isEqualByComparingTo(before);                              // not yet
        // the same month twice is refused; someone without the salary permissions can't
        admin.perform(post("/api/employees/" + pk + "/salary-changes").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().is(422));
        if (!users.existsByUsername("qa-salary-editor")) {
            AppUser u = new AppUser("qa-salary-editor", "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
            u.setPermissionSet(java.util.EnumSet.of(com.poms.domain.Permission.SEE_EMPLOYEES, com.poms.domain.Permission.EDIT_NAME_ID, com.poms.domain.Permission.EDIT_CONTACTS, com.poms.domain.Permission.EDIT_HR, com.poms.domain.Permission.EDIT_SKILLS, com.poms.domain.Permission.EDIT_SALARY, com.poms.domain.Permission.EDIT_BUDGET, com.poms.domain.Permission.BULK_EDIT, com.poms.domain.Permission.EMPLOYEE_FILES, com.poms.domain.Permission.PAST_PO_WORK, com.poms.domain.Permission.REWARDS_EDIT));
            u.setMustChangePassword(false);
            users.save(u);
        }
        MockMvc editor = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf())
                .with(user("qa-salary-editor").authorities(new SimpleGrantedAuthority("PERM_SEE_EMPLOYEES"), new SimpleGrantedAuthority("PERM_EDIT_NAME_ID"), new SimpleGrantedAuthority("PERM_EDIT_CONTACTS"), new SimpleGrantedAuthority("PERM_EDIT_HR"), new SimpleGrantedAuthority("PERM_EDIT_SKILLS"), new SimpleGrantedAuthority("PERM_EDIT_SALARY"), new SimpleGrantedAuthority("PERM_EDIT_BUDGET"), new SimpleGrantedAuthority("PERM_BULK_EDIT"), new SimpleGrantedAuthority("PERM_EMPLOYEE_FILES"), new SimpleGrantedAuthority("PERM_PAST_PO_WORK"), new SimpleGrantedAuthority("PERM_REWARDS_EDIT")))).build();
        editor.perform(post("/api/employees/" + pk + "/salary-changes").contentType(MediaType.APPLICATION_JSON).content(body.replace(from.plusDays(9).toString(), from.plusMonths(1).toString()))).andExpect(status().isForbidden());

        // the month arrives: exactly the amount entered
        admin.perform(put("/api/system/date").contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + from + "\"}")).andExpect(status().isOk());
        assertThat(salary(pk)).isEqualByComparingTo(before.add(new BigDecimal("1234")));
        admin.perform(delete("/api/system/date")).andExpect(status().isOk());
        assertThat(salary(pk)).isEqualByComparingTo(before);

        // cancelled, it never applies
        admin.perform(post("/api/employees/" + pk + "/salary-changes/" + ch.get("id").asLong() + "/cancel")).andExpect(status().isOk());
        admin.perform(put("/api/system/date").contentType(MediaType.APPLICATION_JSON).content("{\"date\":\"" + from + "\"}")).andExpect(status().isOk());
        assertThat(salary(pk)).isEqualByComparingTo(before);
        admin.perform(delete("/api/system/date")).andExpect(status().isOk());
    }
}
