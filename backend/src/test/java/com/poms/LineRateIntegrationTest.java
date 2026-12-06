package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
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

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Different rates on one line: invoices follow each person's rate, the line budget / PO value stays. New POs default to EGP. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-linerate-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class LineRateIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-rates")) {
            AppUser a = new AppUser("qa-rates", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-rates").authorities(
                        new SimpleGrantedAuthority("PERM_POS"), new SimpleGrantedAuthority("PERM_EMPLOYEES"), new SimpleGrantedAuthority("PERM_PROJECTS")))).build();
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        String s = mvc.perform(req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private BigDecimal invoiceAmount(YearMonth m, String po, String code) throws Exception {
        BigDecimal sum = BigDecimal.ZERO;
        for (JsonNode l : fetch("/api/invoices/preview?year=" + m.getYear() + "&month=" + m.getMonthValue() + "&poNumber=" + po).get("lines"))
            if (l.get("employeeId").asText().equals(code)) sum = sum.add(l.get("amount").decimalValue());
        return sum;
    }

    @Test
    void personRateChangesTheInvoiceButNotTheBudget() throws Exception {
        // a current person and their line, from the dashboard
        JsonNode dash = fetch("/api/dashboard");
        JsonNode po = null, line = null, user = null;
        outer:
        for (JsonNode p : dash.get("purchaseOrders"))
            for (JsonNode li : p.get("lineItems"))
                for (JsonNode u : li.get("users"))
                    if (u.get("active").asBoolean() && LocalDate.parse(u.get("from").asText()).isBefore(LocalDate.now().minusMonths(2))) {
                        po = p; line = li; user = u; break outer;
                    }
        assertThat(user).isNotNull();
        long poId = po.get("poId").asLong();
        String poNo = po.get("poNumber").asText(), code = user.get("employeeId").asText();
        BigDecimal budgetBefore = line.get("metrics").get("totalValue").decimalValue();
        BigDecimal poValueBefore = fetch("/api/purchase-orders/" + poId).get("totalValue").decimalValue();
        YearMonth month = YearMonth.now();
        BigDecimal before = invoiceAmount(month, poNo, code);
        assertThat(before.signum()).isPositive();

        // 1) correct the whole period: the full month is billed at the new rate
        BigDecimal newRate = user.get("monthlyRate").decimalValue().add(new BigDecimal("1000.00"));
        send(put("/api/purchase-orders/" + poId + "/assignments/" + user.get("assignmentId").asLong() + "/rate"),
                Map.of("monthlyRate", newRate), 200);
        JsonNode lineAfter = null;
        for (JsonNode li : fetch("/api/dashboard?poNumber=" + poNo).get("purchaseOrders").get(0).get("lineItems"))
            if (li.get("lineItemId").asLong() == line.get("lineItemId").asLong()) lineAfter = li;
        assertThat(lineAfter.get("metrics").get("totalValue").decimalValue()).isEqualByComparingTo(budgetBefore);   // budget kept
        assertThat(fetch("/api/purchase-orders/" + poId).get("totalValue").decimalValue()).isEqualByComparingTo(poValueBefore); // PO value kept
        BigDecimal ratio = before.divide(user.get("monthlyRate").decimalValue(), 10, RoundingMode.HALF_UP);
        assertThat(invoiceAmount(month, poNo, code)).isEqualByComparingTo(newRate.multiply(ratio).setScale(2, RoundingMode.HALF_UP));

        // 2) a new rate from the 16th of next month: that month splits into two pro-rated lines
        YearMonth next = month.plusMonths(1);
        JsonNode cur = null;
        for (JsonNode li : fetch("/api/dashboard?poNumber=" + poNo).get("purchaseOrders").get(0).get("lineItems"))
            for (JsonNode u : li.get("users")) if (u.get("active").asBoolean() && u.get("employeeId").asText().equals(code)) cur = u;
        BigDecimal later = newRate.add(new BigDecimal("2000.00"));
        send(put("/api/purchase-orders/" + poId + "/assignments/" + cur.get("assignmentId").asLong() + "/rate"),
                Map.of("monthlyRate", later, "effectiveFrom", next.atDay(16).toString()), 200);
        int linesForPerson = 0;
        for (JsonNode l : fetch("/api/invoices/preview?year=" + next.getYear() + "&month=" + next.getMonthValue() + "&poNumber=" + poNo).get("lines"))
            if (l.get("employeeId").asText().equals(code)) linesForPerson++;
        assertThat(linesForPerson).isEqualTo(2);
        BigDecimal days = BigDecimal.valueOf(next.lengthOfMonth());
        BigDecimal expected = newRate.multiply(BigDecimal.valueOf(15)).divide(days, 2, RoundingMode.HALF_UP)
                .add(later.multiply(BigDecimal.valueOf(next.lengthOfMonth() - 15)).divide(days, 2, RoundingMode.HALF_UP));
        assertThat(invoiceAmount(next, poNo, code)).isEqualByComparingTo(expected);
        assertThat(fetch("/api/history?type=PurchaseOrder&id=" + poId).toString()).contains("RATE_CHANGED");
        // still one person on the slot
        assertThat(fetch("/api/employees?q=" + code).get(0).get("currentPoNumber").asText()).isEqualTo(poNo);
    }

    @Test
    void lineBudgetIsRateTimesHeadcountTimesMonths() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-BUDGET-1", "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2026-07-31",
                "lineItems", List.of(Map.of("lineNumber", "2", "description", "SharePoint dev", "monthlyRate", 95880.43, "headcount", 3,
                        "allocatedAmount", 1))), 201);   // a typed budget is ignored
        JsonNode line = po.get("lineItems").get(0);
        assertThat(line.get("allocatedAmount").decimalValue()).isEqualByComparingTo("2013489.03");   // 95,880.43 x 3 x 7
        // the line price is really 100,050: budget follows the rate, whatever was in the request
        JsonNode edited = send(put("/api/purchase-orders/" + po.get("id").asLong() + "/line-items/" + line.get("id").asLong()),
                Map.of("lineNumber", "2", "description", "SharePoint dev", "monthlyRate", 100050, "headcount", 3,
                        "allocatedAmount", 2013489.03, "applyRateToCurrent", false), 200);
        assertThat(edited.get("lineItems").get(0).get("allocatedAmount").decimalValue()).isEqualByComparingTo("2101050.00"); // 100,050 x 3 x 7
        assertThat(edited.get("totalValue").decimalValue()).isEqualByComparingTo("2101050.00");
        // PO dates change -> budgets follow the new number of months
        JsonNode longer = send(put("/api/purchase-orders/" + po.get("id").asLong()), Map.of("poNumber", "PO-BUDGET-1", "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2026-12-31", "currency", "EGP"), 200);
        assertThat(longer.get("totalValue").decimalValue()).isEqualByComparingTo("3601800.00");   // 100,050 x 3 x 12
    }

    @Test
    void lineThatCantCoverNextMonthIsFlagged() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        YearMonth now = YearMonth.now();
        YearMonth prev = now.minusMonths(1), next = now.plusMonths(1);
        // 3-month PO, one slot at 10,000 -> budget 30,000
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-SHORT-1", "projectId", projectId,
                "startDate", prev.atDay(1).toString(), "endDate", next.atEndOfMonth().toString(), "currency", "EGP",
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 10000, "headcount", 1),
                        Map.of("lineNumber", "2", "description", "Tester", "monthlyRate", 8000, "headcount", 1))), 201);
        long poId = po.get("id").asLong();
        long line1 = po.get("lineItems").get(0).get("id").asLong(), line2 = po.get("lineItems").get(1).get("id").asLong();
        for (Object[] p : new Object[][]{{line1, "Short Line Person", "short.line@example.test", "+201000000101"}, {line2, "Fine Line Person", "fine.line@example.test", "+201000000102"}})
            send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", p[1], "email", p[2], "phone", p[3], "role", "Dev",
                    "hireDate", prev.atDay(1).toString(), "lineItemId", p[0]), 201);
        // the person on line 1 is billed 20,000 (above the line rate): by the end of this month 40,000 is billed of a 30,000 budget
        JsonNode assignment = null;
        for (JsonNode li : fetch("/api/dashboard?poNumber=PO-SHORT-1").get("purchaseOrders").get(0).get("lineItems"))
            if (li.get("lineItemId").asLong() == line1) assignment = li.get("users").get(0);
        send(put("/api/purchase-orders/" + poId + "/assignments/" + assignment.get("assignmentId").asLong() + "/rate"), Map.of("monthlyRate", 20000), 200);

        JsonNode actions = fetch("/api/actions?poId=" + poId);
        assertThat(actions.get("linesShort").asInt()).isEqualTo(1);
        JsonNode alert = actions.get("lines").get(0);
        assertThat(alert.get("lineItemId").asLong()).isEqualTo(line1);
        assertThat(alert.get("reason").asText()).isEqualTo("LINE_CANT_COVER_NEXT_MONTH");
        assertThat(alert.get("budget").decimalValue()).isEqualByComparingTo("30000");
        assertThat(alert.get("leftAfterThisMonth").decimalValue()).isEqualByComparingTo("-10000");
        assertThat(alert.get("nextMonthNeed").decimalValue()).isEqualByComparingTo("20000");
        assertThat(alert.get("shortfall").decimalValue()).isEqualByComparingTo("30000");
        assertThat(alert.get("nextMonth").asText()).isEqualTo(next.toString());
        assertThat(alert.get("people").toString()).contains("Short Line Person");
        assertThat(actions.get("lines").toString()).doesNotContain("\"lineItemId\":" + line2 + ",");  // line 2 is fine
    }

    @Test
    void fractionalHeadcountFromPoQty() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        // 9-month PO; PO line Qty 21 units at 52,452.70 -> headcount 21 / 9 = 2.333333, budget = PO line subtotal 1,101,506.70
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-QTY-1", "projectId", projectId,
                "startDate", "2026-09-01", "endDate", "2027-05-31",
                "lineItems", List.of(Map.of("lineNumber", "2", "description", "BE_ESHOP_JR", "monthlyRate", 52452.70, "headcount", 2.333333))), 201);
        JsonNode line = po.get("lineItems").get(0);
        assertThat(line.get("headcount").decimalValue()).isEqualByComparingTo("2.333333");
        assertThat(line.get("allocatedAmount").decimalValue()).isEqualByComparingTo("1101506.70");
        assertThat(line.get("availableSlots").asLong()).isEqualTo(3);   // 2.33 people -> 3 slots
        // editing to another decimal recalculates the budget
        send(put("/api/purchase-orders/" + po.get("id").asLong() + "/line-items/" + line.get("id").asLong()),
                Map.of("lineNumber", "2", "description", "BE_ESHOP_JR", "monthlyRate", 52452.70, "headcount", 0.5), 200);
        JsonNode after = fetch("/api/purchase-orders/" + po.get("id").asLong()).get("lineItems").get(0);
        assertThat(after.get("allocatedAmount").decimalValue()).isEqualByComparingTo("236037.15");   // 52,452.70 x 4.5 units
        assertThat(after.get("availableSlots").asLong()).isEqualTo(1);
        // Remaining = budget - billed so far (not minus the forecast); the forecast view is remainingAfterPlan
        JsonNode m = fetch("/api/dashboard?poNumber=PO-QTY-1").get("purchaseOrders").get(0).get("lineItems").get(0).get("metrics");
        assertThat(m.get("remaining").decimalValue()).isEqualByComparingTo(m.get("totalValue").decimalValue().subtract(m.get("utilized").decimalValue()));
        assertThat(m.get("remainingAfterPlan").decimalValue()).isEqualByComparingTo(m.get("totalValue").decimalValue().subtract(m.get("committed").decimalValue()));
    }

    @Test
    void startDateOnALineCanBeMoved() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-START-1", "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2026-12-31", "currency", "EGP",
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 30000, "headcount", 1))), 201);
        long poId = po.get("id").asLong();
        JsonNode emp = send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Start Mover", "email", "start.mover@example.test",
                "phone", "+201000000201", "role", "Dev", "hireDate", "2026-03-01", "lineItemId", po.get("lineItems").get(0).get("id").asLong()), 201);
        long assignmentId = fetch("/api/dashboard?poNumber=PO-START-1").get("purchaseOrders").get(0).get("lineItems").get(0).get("users").get(0).get("assignmentId").asLong();
        String url = "/api/purchase-orders/" + poId + "/assignments/" + assignmentId + "/start-date";

        // started earlier than recorded: the first allocation moves the hire date with it; March is now billed in full
        send(put(url), Map.of("startDate", "2026-02-01"), 200);
        JsonNode user = fetch("/api/dashboard?poNumber=PO-START-1").get("purchaseOrders").get(0).get("lineItems").get(0).get("users").get(0);
        assertThat(user.get("startDate").asText()).isEqualTo("2026-02-01");
        assertThat(fetch("/api/employees/" + emp.get("id").asLong()).get("hireDate").asText()).isEqualTo("2026-02-01");
        assertThat(invoiceAmount(YearMonth.of(2026, 2), "PO-START-1", emp.get("employeeId").asText())).isEqualByComparingTo("30000");

        // after the PO ends -> rejected with a field message
        JsonNode err = send(put(url), Map.of("startDate", "2027-01-15"), 422);
        assertThat(err.get("fieldErrors").get("startDate").asText()).contains("2026-12-31");

        // the current line has no end of its own: setting one is refused
        String period = "/api/purchase-orders/" + poId + "/assignments/" + assignmentId + "/period";
        JsonNode cur = send(put(period), Map.of("startDate", "2026-02-01", "endDate", "2026-06-30"), 422);
        assertThat(cur.get("fieldErrors").get("endDate").asText()).contains("re-allocate");
    }

    @Test
    void aContractThatAlreadyEndedIsAddedAsResignedHistoryAndItsLinePeriodStaysInsideIt() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-CONTRACT-1", "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2026-12-31", "currency", "EGP",
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 30000, "headcount", 1))), 201);
        long poId = po.get("id").asLong(), lineId = po.get("lineItems").get(0).get("id").asLong();
        String today = fetch("/api/system/date").get("systemDate").asText();
        String hire = "2026-02-01", contractEnd = "2026-05-31";
        assertThat(contractEnd.compareTo(today)).isNegative();

        // hire date + a contract end that has passed -> Resigned on the contract end, the line period is history
        JsonNode emp = send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Ended Contract", "email", "ended.contract@example.test",
                "phone", "+201000000911", "role", "Dev", "hireDate", hire, "lineItemId", lineId,
                "extra", Map.of("contractEndDate", contractEnd)), 201);
        assertThat(emp.get("status").asText()).isEqualTo("RESIGNED");
        assertThat(emp.get("lastWorkingDay").asText()).isEqualTo(contractEnd);
        assertThat(emp.get("currentAssignment").isNull()).isTrue();
        JsonNode h = emp.get("poHistory").get(0);
        assertThat(h.get("startDate").asText()).isEqualTo(hire);
        assertThat(h.get("endDate").asText()).isEqualTo(contractEnd);
        // ...and it took no slot: a normal hire still fits on the line
        JsonNode normal = send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Normal Hire", "email", "normal.hire@example.test",
                "phone", "+201000000912", "role", "Dev", "hireDate", "2026-06-01", "lineItemId", lineId), 201);
        assertThat(normal.get("status").asText()).isEqualTo("HIRED");

        // the ended period can be moved, inside the contract only
        long aid = 0;
        for (JsonNode u : fetch("/api/dashboard?poNumber=PO-CONTRACT-1").get("purchaseOrders").get(0).get("lineItems").get(0).get("users"))
            if (u.get("employeeId").asText().equals(emp.get("employeeId").asText())) aid = u.get("assignmentId").asLong();
        String period = "/api/purchase-orders/" + poId + "/assignments/" + aid + "/period";
        JsonNode past = send(put(period), Map.of("startDate", "2026-03-01", "endDate", "2026-06-15"), 422);
        assertThat(past.get("fieldErrors").get("endDate").asText()).contains(contractEnd);
        send(put(period), Map.of("startDate", "2026-03-01", "endDate", "2026-04-30"), 200);
        JsonNode moved = fetch("/api/employees/" + emp.get("id").asLong()).get("poHistory").get(0);
        assertThat(moved.get("startDate").asText()).isEqualTo("2026-03-01");
        assertThat(moved.get("endDate").asText()).isEqualTo("2026-04-30");
    }

    @Test
    void linePositionBudgetIsSetAndInheritedByNewHires() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-PB-1", "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2026-12-31",
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 30000, "headcount", 2, "positionBudget", 20000),
                        Map.of("lineNumber", "2", "description", "QA", "monthlyRate", 20000, "headcount", 1))), 201);
        long poId = po.get("id").asLong();
        assertThat(po.get("lineItems").get(0).get("positionBudget").decimalValue()).isEqualByComparingTo("20000");
        assertThat(po.get("lineItems").get(1).get("positionBudget").isNull()).isTrue();     // flagged "position budget needed"
        long line2 = po.get("lineItems").get(1).get("id").asLong();
        send(put("/api/purchase-orders/" + poId + "/line-items/" + line2 + "/position-budget"), Map.of("positionBudget", 15000), 200);
        JsonNode row = fetch("/api/dashboard?poNumber=PO-PB-1").get("purchaseOrders").get(0).get("lineItems");
        for (JsonNode li : row) assertThat(li.get("positionBudget").isNull()).isFalse();
        // Add candidate: the line's budget comes with the allocation option so the form can pre-fill it
        JsonNode option = null;
        for (JsonNode o : fetch("/api/allocation-options")) if (o.get("lineItemId").asLong() == line2 && "LINE_ITEM".equals(o.get("type").asText())) option = o;
        assertThat(option).isNotNull();
        assertThat(option.get("positionBudget").decimalValue()).isEqualByComparingTo("15000");
        JsonNode emp =send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Budget Heir", "email", "budget.heir@example.test",
                "phone", "+201000000301", "role", "QA", "hireDate", "2026-02-01", "lineItemId", line2), 201);
        assertThat(fetch("/api/employees/" + emp.get("id").asLong()).get("positionBudget").decimalValue()).isEqualByComparingTo("15000");
    }

    @Test
    void positionBudgetSuggestedFromSameRoleOnOtherPos() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        send(post("/api/purchase-orders"), Map.of("poNumber", "PO-SUG-A", "projectId", projectId, "startDate", "2026-01-01", "endDate", "2026-12-31",
                "lineItems", List.of(Map.of("lineNumber", "4", "description", "TESTING_ESHOP_SR", "monthlyRate", 82949.86, "headcount", 1, "positionBudget", 50000),
                        Map.of("lineNumber", "5", "description", "Chatbot_Eshop_SR", "monthlyRate", 77000, "headcount", 1, "positionBudget", 47000))), 201);
        JsonNode b = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-SUG-B", "projectId", projectId, "startDate", "2026-01-01", "endDate", "2026-12-31",
                "lineItems", List.of(Map.of("lineNumber", "19", "description", "Testing_Eshop_SR1", "monthlyRate", 82949.86, "headcount", 2),
                        Map.of("lineNumber", "7", "description", "Ext_Eshop_SR", "monthlyRate", 77000, "headcount", 1))), 201);
        JsonNode sug = fetch("/api/purchase-orders/" + b.get("id").asLong() + "/position-budget-suggestions");
        JsonNode testing = sug.get(b.get("lineItems").get(0).get("id").asText());
        assertThat(testing.get(0).get("positionBudget").decimalValue()).isEqualByComparingTo("50000");
        assertThat(testing.get(0).get("match").asText()).isEqualTo("SAME_ROLE");
        assertThat(testing.get(0).get("sources").get(0).asText()).isEqualTo("PO-SUG-A L4 (line budget)");
        // different role but the same monthly rate -> offered as "same rate"
        JsonNode ext = sug.get(b.get("lineItems").get(1).get("id").asText());
        assertThat(ext.get(0).get("positionBudget").decimalValue()).isEqualByComparingTo("47000");
        assertThat(ext.get(0).get("match").asText()).isEqualTo("SAME_RATE");
    }

    @Test
    void newPoDefaultsToEgp() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode created = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-EGP-1", "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2026-12-31",
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 1000, "headcount", 1))), 201);
        assertThat(created.get("currency").asText()).isEqualTo("EGP");
    }
}
