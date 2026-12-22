package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.service.ClockService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Someone working before their PO arrived: a temporary unit price shows each month's amount, never invoiced; the PO line's price replaces it. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-temp-price;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class TemporaryPriceIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    static final RequestPostProcessor ADMIN = user("qa-temp-admin"), NO_PRICES = user("qa-temp-viewer");

    private void ensureUser(String name, Set<Permission> perms) {
        AppUser a = users.findByUsername(name).orElseGet(() -> new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.PMO));
        a.setMustChangePassword(false);
        a.setPermissionSet(perms);
        users.save(a);
    }

    @BeforeEach
    void setUp() {
        ensureUser("qa-temp-admin", EnumSet.allOf(Permission.class));
        ensureUser("qa-temp-viewer", EnumSet.of(Permission.POSITIONS, Permission.SEE_EMPLOYEES, Permission.SEE_ACTIVE_PO, Permission.INVOICES, Permission.SEE_INVOICES));
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf())).build();
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected, RequestPostProcessor as) throws Exception {
        String s = mvc.perform(req.with(as).contentType(MediaType.APPLICATION_JSON).content(body == null ? "" : json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }
    private JsonNode fetch(String url) throws Exception { return send(get(url), null, 200, ADMIN); }
    private JsonNode draft(YearMonth m, long project) throws Exception {
        return fetch("/api/invoices/preview?year=" + m.getYear() + "&month=" + m.getMonthValue() + "&projectIds=" + project);
    }
    private long project(String name) throws Exception {
        return send(post("/api/projects"), Map.of("name", name, "clientName", "Client"), 201, ADMIN).get("id").asLong();
    }
    /** Hired onto a new position without a PO: [vacancy id, employee id]. */
    private long[] hire(long project, String name, String phone, LocalDate from) throws Exception {
        long vid = send(post("/api/vacancies"), Map.of("projectId", project, "role", "Engineer", "seniority", "Mid"), 201, ADMIN).get("id").asLong();
        long id = send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", name, "email", name.replace(' ', '.').toLowerCase() + "@example.test",
                "phone", phone, "role", "Engineer", "hireDate", from.toString(), "vacancyId", vid), 201, ADMIN).get("id").asLong();
        return new long[]{vid, id};
    }
    private long line(String poNumber, long project, LocalDate from, int price) throws Exception {
        return send(post("/api/purchase-orders"), Map.of("poNumber", poNumber, "projectId", project, "startDate", from.toString(), "endDate", from.plusMonths(12).toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Eng", "monthlyRate", price, "headcount", 1))), 201, ADMIN).get("lineItems").get(0).get("id").asLong();
    }
    private void price(long vacancy, Object value, int expected, RequestPostProcessor as) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("monthlyRate", value);
        send(put("/api/vacancies/" + vacancy + "/temporary-price"), body, expected, as);
    }
    private static void same(JsonNode n, BigDecimal v) { assertThat(n.decimalValue()).isEqualByComparingTo(v); }

    private JsonNode history(long employee) throws Exception { return fetch("/api/history?type=Employee&id=" + employee); }

    @Test
    void aWrongCurrentPoIsCorrectedOrDeletedWithoutATraceInThePoHistory() throws Exception {
        YearMonth now = YearMonth.from(clock.today()), last = now.minusMonths(1);
        long project = project("Wrong Line Project");
        long[] p = hire(project, "Wrongly Placed", "+201000000891", last.atDay(1));
        long wrong = line("PO-WRONG-1", project, last.atDay(1), 10000), right = line("PO-RIGHT-1", project, last.atDay(1), 25000);
        send(put("/api/vacancies/" + p[0] + "/po"), Map.of("lineItemId", wrong), 200, ADMIN);
        String emp = "/api/employees/" + p[1];
        long a = fetch(emp).get("currentAssignment").get("id").asLong();

        send(put(emp + "/assignments/" + a), Map.of("lineItemId", right), 403, NO_PRICES);
        JsonNode fixed = send(put(emp + "/assignments/" + a), Map.of("lineItemId", right, "reason", "typo"), 200, ADMIN);
        assertThat(fixed.get("currentAssignment").get("poNumber").asText()).isEqualTo("PO-RIGHT-1");
        assertThat(fixed.get("currentAssignment").get("startDate").asText()).isEqualTo(last.atDay(1).toString());
        same(fixed.get("currentAssignment").get("monthlyRate"), new BigDecimal("25000"));
        assertThat(fixed.get("poHistory")).isEmpty();
        assertThat(history(p[1]).toString()).contains("PO_CORRECTED", "PO-WRONG-1 line 1", "PO-RIGHT-1 line 1", "typo");
        // the wrong line is free again, the right one is taken
        long[] q = hire(project, "Second Person", "+201000000892", last.atDay(1));
        send(put("/api/vacancies/" + q[0] + "/po"), Map.of("lineItemId", wrong), 200, ADMIN);
        long b = fetch("/api/employees/" + q[1]).get("currentAssignment").get("id").asLong();
        send(put("/api/employees/" + q[1] + "/assignments/" + b), Map.of("lineItemId", right), 422, ADMIN);
        // the draft bills the right line
        assertThat(draft(last, project).get("lines").toString()).contains("PO-RIGHT-1");

        // deleting: they wait for a PO again, in the same position
        send(delete(emp + "/past-assignments/" + a), null, 422, ADMIN);   // the plain "remove a past entry" never takes the current one
        JsonNode off = send(delete(emp + "/past-assignments/" + a + "?current=true"), null, 200, ADMIN);
        assertThat(off.get("currentAssignment").isNull()).isTrue();
        assertThat(off.get("poHistory")).isEmpty();
        assertThat(off.get("waitingForPo").get("vacancyId").asLong()).isEqualTo(p[0]);
        assertThat(history(p[1]).toString()).contains("PO_HISTORY_REMOVED", "given by mistake");
        send(put("/api/vacancies/" + p[0] + "/po"), Map.of("lineItemId", right), 200, ADMIN);

        // once invoiced, neither is allowed
        send(post("/api/invoices"), Map.of("year", last.getYear(), "month", last.getMonthValue(), "projectIds", List.of(project)), 201, ADMIN);
        long c = fetch(emp).get("currentAssignment").get("id").asLong();
        send(delete(emp + "/past-assignments/" + c + "?current=true"), null, 422, ADMIN);
        send(put(emp + "/assignments/" + c), Map.of("lineItemId", line("PO-RIGHT-2", project, last.atDay(1), 100)), 422, ADMIN);
    }

    @Test
    void removingTheWrongPreviousPoLetsTheCurrentOneCoverItsTime() throws Exception {
        YearMonth last = YearMonth.from(clock.today()).minusMonths(1);
        LocalDate start = last.atDay(1), move = last.atDay(15);
        long project = project("Extend Project");
        long[] p = hire(project, "Moved Along", "+201000000893", start);
        long wrong = line("PO-EXT-1", project, start, 10000), right = line("PO-EXT-2", project, start, 20000);
        send(put("/api/vacancies/" + p[0] + "/po"), Map.of("lineItemId", wrong), 200, ADMIN);
        String emp = "/api/employees/" + p[1];
        JsonNode moved = send(post(emp + "/transfer"), Map.of("lineItemId", right, "effectiveDate", move.toString()), 200, ADMIN);
        long old = moved.get("poHistory").get(0).get("id").asLong();
        JsonNode done = send(delete(emp + "/past-assignments/" + old + "?extendCurrent=true"), null, 200, ADMIN);
        assertThat(done.get("poHistory")).isEmpty();
        assertThat(done.get("currentAssignment").get("startDate").asText()).isEqualTo(start.toString());

        // into an open position on another line: that one is filled
        long third = line("PO-EXT-3", project, start, 30000);
        long open = send(post("/api/vacancies"), Map.of("projectId", project, "role", "Engineer", "seniority", "Mid", "lineItemId", third), 201, ADMIN).get("id").asLong();
        long cur = done.get("currentAssignment").get("id").asLong();
        JsonNode into = send(put(emp + "/assignments/" + cur), Map.of("lineItemId", third, "vacancyId", open), 200, ADMIN);
        assertThat(into.get("currentAssignment").get("poNumber").asText()).isEqualTo("PO-EXT-3");
        send(put(emp + "/assignments/" + cur), Map.of("lineItemId", wrong, "startDate", start.minusMonths(6).toString()), 422, ADMIN);
    }

    @Test
    void monthsShowTheirAmountButAreNeverInvoicedUntilThePoLinePriceTakesOver() throws Exception {
        YearMonth now = YearMonth.from(clock.today()), last = now.minusMonths(1);
        LocalDate start = last.atDay(11);
        long project = project("Temp Price Project");
        long[] p = hire(project, "Temp Priced", "+201000000801", start);

        // listed without an amount until a price is given
        JsonNode w = draft(last, project).get("waiting");
        assertThat(w.size()).isEqualTo(1);
        assertThat(w.get(0).get("amount").isNull()).isTrue();
        assertThat(fetch("/api/employees/" + p[1]).get("waitingForPo").get("monthlyRate").isNull()).isTrue();

        price(p[0], 30000, 403, NO_PRICES);
        price(p[0], 0, 400, ADMIN);
        price(p[0], 30000, 204, ADMIN);

        int days = last.lengthOfMonth() - 10;
        BigDecimal part = new BigDecimal(30000).multiply(BigDecimal.valueOf(days)).divide(BigDecimal.valueOf(last.lengthOfMonth()), 2, java.math.RoundingMode.HALF_UP);
        w = draft(last, project).get("waiting").get(0);
        same(w.get("amount"), part);
        assertThat(w.get("activeDays").asInt()).isEqualTo(days);
        JsonNode d = draft(now, project);
        same(d.get("waiting").get(0).get("amount"), new BigDecimal(30000));
        same(d.get("waiting").get(0).get("soFar"), part.add(new BigDecimal(30000)));
        assertThat(draft(last.minusMonths(1), project).get("waiting").size()).isZero();   // not hired yet

        // not on the draft, its total or an invoice
        assertThat(d.get("lines").size()).isZero();
        same(d.get("total"), BigDecimal.ZERO);
        send(post("/api/invoices"), Map.of("year", now.getYear(), "month", now.getMonthValue(), "projectIds", List.of(project)), 422, ADMIN);
        boolean offered = false;
        for (JsonNode id : fetch("/api/invoices/billing-state?year=" + now.getYear() + "&month=" + now.getMonthValue()).get("waitingProjectIds")) offered |= id.asLong() == project;
        assertThat(offered).isTrue();

        // someone who may not see unit prices doesn't get it from the profile
        assertThat(send(get("/api/employees/" + p[1]), null, 200, NO_PRICES).get("waitingForPo").get("monthlyRate").isNull()).isTrue();

        // the PO arrives with another price: that one is billed, for the months the PO covers
        long line = line("PO-TEMP-1", project, last.atDay(1), 40000);
        same(send(put("/api/vacancies/" + p[0] + "/po"), Map.of("lineItemId", line), 200, ADMIN).get("monthlyRate"), new BigDecimal(40000));
        d = draft(now, project);
        assertThat(d.get("waiting").size()).isZero();
        assertThat(d.get("lines").size()).isEqualTo(1);
        same(d.get("total"), new BigDecimal(40000));
        assertThat(draft(last, project).get("lines").get(0).get("activeDays").asInt()).isEqualTo(days);
        JsonNode emp = fetch("/api/employees/" + p[1]);
        assertThat(emp.get("waitingForPo").isNull()).isTrue();
        same(emp.get("currentAssignment").get("monthlyRate"), new BigDecimal(40000));   // not a special price
        price(p[0], 35000, 422, ADMIN);
        send(post("/api/invoices"), Map.of("year", now.getYear(), "month", now.getMonthValue(), "projectIds", List.of(project)), 201, ADMIN);
    }

    /** An invoice issued for a project covers its PO only; the person without a PO stays on the waiting list. */
    @Test
    void issuingLeavesOutWhoeverStillWaits() throws Exception {
        YearMonth now = YearMonth.from(clock.today());
        long project = project("Temp Mixed Project");
        long[] onPo = hire(project, "Mixed One", "+201000000802", now.atDay(1)), waits = hire(project, "Mixed Two", "+201000000803", now.atDay(1));
        price(waits[0], 25000, 204, ADMIN);
        send(put("/api/vacancies/" + onPo[0] + "/po"), Map.of("lineItemId", line("PO-TEMP-2", project, now.atDay(1), 50000)), 200, ADMIN);
        JsonNode inv = send(post("/api/invoices"), Map.of("year", now.getYear(), "month", now.getMonthValue(), "projectIds", List.of(project)), 201, ADMIN);
        same(inv.get("summary").get("totalAmount"), new BigDecimal(50000));
        assertThat(inv.get("summary").get("lineCount").asInt()).isEqualTo(1);
        JsonNode d = draft(now, project);
        assertThat(d.get("lines").size()).isZero();
        same(d.get("waiting").get(0).get("amount"), new BigDecimal(25000));
        // choosing a PO leaves people without one out
        assertThat(fetch("/api/invoices/preview?year=" + now.getYear() + "&month=" + now.getMonthValue() + "&poNumbers=PO-TEMP-2").get("waiting").size()).isZero();
        price(waits[0], null, 204, ADMIN);
        assertThat(draft(now, project).get("waiting").get(0).get("amount").isNull()).isTrue();
    }

    /** The same billing sheet as an invoice's, for the people without a PO: this month's days and pay, PO "Pending". */
    @Test
    void billingSheetForPeopleWithoutAPo() throws Exception {
        YearMonth now = YearMonth.from(clock.today()), last = now.minusMonths(1);
        long project = project("Temp Sheet Project");
        String url = "/api/invoices/waiting/export?projectIds=" + project + "&year=";
        send(get(url + now.getYear() + "&month=" + now.getMonthValue()), null, 422, ADMIN);
        price(hire(project, "Sheet Priced", "+201000000806", last.atDay(11))[0], 30000, 204, ADMIN);
        hire(project, "Sheet Unpriced", "+201000000807", last.atDay(1));

        byte[] file = mvc.perform(get(url + last.getYear() + "&month=" + last.getMonthValue()).with(ADMIN)).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        double part = draft(last, project).get("waiting").get(0).get("amount").asDouble();
        try (var wb = new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(file))) {
            assertThat(wb.getNumberOfSheets()).isEqualTo(1);
            var sh = wb.getSheetAt(0);
            assertThat(sh.getSheetName()).endsWith("Temp Sheet Project");
            assertThat(sh.getRow(5).getCell(0).getStringCellValue()).isEqualTo("Pending");
            assertThat(sh.getRow(5).getCell(2).getStringCellValue()).isEqualTo("Sheet Priced");
            assertThat(sh.getRow(5).getCell(5).getStringCellValue()).isEqualTo("Engineer");
            assertThat(sh.getRow(5).getCell(7).getNumericCellValue()).isEqualTo(last.lengthOfMonth() - 10);
            assertThat(sh.getRow(5).getCell(8).getNumericCellValue()).isEqualTo(30000);
            assertThat(sh.getRow(5).getCell(9).getNumericCellValue()).isEqualTo(part);
            assertThat(sh.getRow(6).getCell(9).getCellType()).isEqualTo(org.apache.poi.ss.usermodel.CellType.BLANK);   // no price yet
            assertThat(sh.getRow(7).getCell(9).getNumericCellValue()).isEqualTo(part);
            assertThat(sh.getRow(9).getCell(0).getStringCellValue()).contains("not an invoice");
        }
    }

    /** Put straight on another PO line from their profile: only the days before it still wait. */
    @Test
    void movedToAPoFromTheProfileKeepsTheEarlierDaysWaiting() throws Exception {
        YearMonth now = YearMonth.from(clock.today()), last = now.minusMonths(1);
        long project = project("Temp Moved Project");
        long[] p = hire(project, "Temp Moved", "+201000000804", last.atDay(1));
        price(p[0], 20000, 204, ADMIN);
        long line = line("PO-TEMP-3", project, now.atDay(1), 45000);
        send(post("/api/employees/" + p[1] + "/transfer"), Map.of("lineItemId", line, "effectiveDate", now.atDay(1).toString()), 200, ADMIN);
        same(draft(last, project).get("waiting").get(0).get("amount"), new BigDecimal(20000));
        JsonNode kept = draft(now, project).get("waiting").get(0);
        assertThat(kept.get("activeDays").asInt()).isZero();
        same(kept.get("soFar"), new BigDecimal(20000));
        same(draft(now, project).get("total"), new BigDecimal(45000));
        same(fetch("/api/employees/" + p[1]).get("waitingForPo").get("uncoveredAmount"), new BigDecimal(20000));
    }

    /** The PO starts after they did: the days before it stay listed at the temporary price, never invoiced, until PO work covers them. */
    @Test
    void daysBeforeThePoStayListedUntilAPoCoversThem() throws Exception {
        YearMonth now = YearMonth.from(clock.today()), last = now.minusMonths(1), first = now.minusMonths(2);
        long project = project("Temp Late Project");
        long[] p = hire(project, "Temp Late", "+201000000805", first.atDay(1));
        price(p[0], 20000, 204, ADMIN);
        send(put("/api/vacancies/" + p[0] + "/po"), Map.of("lineItemId", line("PO-TEMP-4", project, now.atDay(1), 45000)), 200, ADMIN);

        same(draft(first, project).get("waiting").get(0).get("amount"), new BigDecimal(20000));
        same(draft(last, project).get("waiting").get(0).get("soFar"), new BigDecimal(40000));
        assertThat(draft(first.minusMonths(1), project).get("waiting").size()).isZero();
        JsonNode d = draft(now, project), w = d.get("waiting").get(0);
        same(w.get("amount"), BigDecimal.ZERO);
        same(w.get("soFar"), new BigDecimal(40000));
        assertThat(w.get("uncoveredUntil").asText()).isEqualTo(last.atEndOfMonth().toString());
        same(d.get("total"), new BigDecimal(45000));
        send(post("/api/invoices"), Map.of("year", last.getYear(), "month", last.getMonthValue(), "projectIds", List.of(project)), 422, ADMIN);

        // their price can still be corrected, without touching the price on the PO
        price(p[0], 30000, 204, ADMIN);
        JsonNode emp = fetch("/api/employees/" + p[1]);
        same(emp.get("waitingForPo").get("uncoveredAmount"), new BigDecimal(60000));
        same(emp.get("currentAssignment").get("monthlyRate"), new BigDecimal(45000));

        // an older PO recorded for the first month leaves only the second; one for both ends it
        long old = line("PO-TEMP-5", project, first.atDay(1), 25000);
        send(post("/api/employees/" + p[1] + "/past-assignments"), Map.of("lineItemId", old, "startDate", first.atDay(1).toString(), "endDate", first.atEndOfMonth().toString(), "monthlyRate", 25000), 200, ADMIN);
        w = draft(now, project).get("waiting").get(0);
        assertThat(w.get("since").asText()).isEqualTo(last.atDay(1).toString());
        same(w.get("soFar"), new BigDecimal(30000));
        send(post("/api/employees/" + p[1] + "/past-assignments"), Map.of("lineItemId", old, "startDate", last.atDay(1).toString(), "endDate", last.atEndOfMonth().toString(), "monthlyRate", 25000), 200, ADMIN);
        assertThat(draft(now, project).get("waiting").size()).isZero();
        assertThat(fetch("/api/employees/" + p[1]).get("waitingForPo").isNull()).isTrue();
    }
}
