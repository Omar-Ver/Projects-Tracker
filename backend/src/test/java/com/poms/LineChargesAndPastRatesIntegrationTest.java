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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Changing the rate of someone who already left a line, and charges billed on a PO line without a candidate. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-charges-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class LineChargesAndPastRatesIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc mvc;

    /** Everyday PO / employee / invoice work, without the two new permissions. */
    static final List<String> BASE = List.of("PERM_PO_EDIT", "PERM_PO_LINES", "PERM_PO_PRICES", "PERM_POSITIONS", "PERM_POSITION_PO", "PERM_SPOC_DIRECTORY", "PERM_PROJECTS", "PERM_EMPLOYEES_ADD", "PERM_EDIT_NAME_ID", "PERM_EDIT_CONTACTS", "PERM_EDIT_HR", "PERM_EDIT_SKILLS", "PERM_EDIT_SALARY", "PERM_EDIT_BUDGET", "PERM_BULK_EDIT", "PERM_EMPLOYEE_FILES", "PERM_PAST_PO_WORK", "PERM_REWARDS_EDIT",
            "PERM_EMPLOYEES_MOVE", "PERM_INVOICES", "PERM_DELETE", "PERM_SEE_INVOICES", "PERM_SEE_POS", "PERM_SEE_EMPLOYEES", "PERM_SEE_PROJECTS", "PERM_SEE_DASHBOARD", "PERM_COST_SPLIT",
            "PERM_SEE_UNIT_PRICE", "PERM_SEE_ACTIVE_PO", "PERM_SEE_PO_HISTORY", "PERM_SEE_CHANGE_HISTORY");

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-charges")) {
            AppUser a = new AppUser("qa-charges", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf())).build();
    }

    /** A stored user with the everyday permissions plus these (requests use the permissions in the database). */
    private RequestPostProcessor as(String... extra) {
        List<String> all = new java.util.ArrayList<>(BASE);
        all.addAll(List.of(extra));
        return stored(all);
    }

    /** A stored user with exactly these permissions. */
    private RequestPostProcessor only(String... perms) { return stored(List.of(perms)); }

    private RequestPostProcessor stored(List<String> perms) {
        java.util.Set<com.poms.domain.Permission> set = java.util.EnumSet.noneOf(com.poms.domain.Permission.class);
        for (String p : perms) set.add(com.poms.domain.Permission.valueOf(p.replace("PERM_", "")));
        String name = "qa-chg-" + Integer.toHexString(set.toString().hashCode());
        if (!users.existsByUsername(name)) {
            AppUser u = new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
            u.setPermissionSet(set);
            u.setMustChangePassword(false);
            users.save(u);
        }
        return user(name).authorities(new SimpleGrantedAuthority("PERM_SEE_POS"));
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url).with(as())).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode send(MockHttpServletRequestBuilder req, RequestPostProcessor who, Object body, int expected) throws Exception {
        String s = mvc.perform(req.with(who).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private JsonNode newPo(String number, YearMonth from, YearMonth to) throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        return send(post("/api/purchase-orders"), as(), Map.of("poNumber", number, "projectId", projectId,
                "startDate", from.atDay(1).toString(), "endDate", to.atEndOfMonth().toString(), "currency", "EGP",
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Developer", "monthlyRate", 10000, "headcount", 1),
                        Map.of("lineNumber", "2", "description", "Tester", "monthlyRate", 8000, "headcount", 1))), 201);
    }

    private List<JsonNode> lines(YearMonth m, String po) throws Exception {
        List<JsonNode> out = new java.util.ArrayList<>();
        fetch("/api/invoices/preview?year=" + m.getYear() + "&month=" + m.getMonthValue() + "&poNumber=" + po).get("lines").forEach(out::add);
        return out;
    }

    @Test
    void rateOfSomeoneWhoLeftTheLineNeedsItsOwnPermission() throws Exception {
        YearMonth now = YearMonth.now(), prev = now.minusMonths(1), next = now.plusMonths(1);
        JsonNode po = newPo("PO-PAST-1", prev, next);
        long poId = po.get("id").asLong();
        long line1 = po.get("lineItems").get(0).get("id").asLong(), line2 = po.get("lineItems").get(1).get("id").asLong();
        JsonNode emp = send(post("/api/employees"), as(), Map.of("autoGenerateId", true, "fullName", "Past Rate Person",
                "email", "past.rate@example.test", "phone", "+201000000301", "role", "Developer",
                "hireDate", prev.atDay(1).toString(), "lineItemId", line1), 201);
        String code = emp.get("employeeId").asText();
        // moved to line 2 this month: the line 1 allocation is now finished
        Map<String, Object> move = new HashMap<>(Map.of("lineItemId", line2, "effectiveDate", now.atDay(1).toString()));
        send(post("/api/employees/" + emp.get("id").asLong() + "/transfer"), as(), move, 200);
        JsonNode left = null;
        for (JsonNode li : fetch("/api/dashboard?poNumber=PO-PAST-1").get("purchaseOrders").get(0).get("lineItems"))
            for (JsonNode u : li.get("users"))
                if (li.get("lineItemId").asLong() == line1 && !u.get("active").asBoolean() && u.get("employeeId").asText().equals(code)) left = u;
        assertThat(left).isNotNull();
        String url = "/api/purchase-orders/" + poId + "/assignments/" + left.get("assignmentId").asLong() + "/rate";

        // "POs & Vacancies" alone can't change a finished allocation's rate
        send(put(url), as(), Map.of("monthlyRate", 9000), 403);
        // nor can anyone without either permission reach it
        send(put(url), only("PERM_EDIT_NAME_ID", "PERM_EDIT_CONTACTS", "PERM_EDIT_HR", "PERM_EDIT_SKILLS", "PERM_EDIT_SALARY", "PERM_EDIT_BUDGET", "PERM_BULK_EDIT", "PERM_EMPLOYEE_FILES", "PERM_PAST_PO_WORK", "PERM_REWARDS_EDIT"), Map.of("monthlyRate", 9000), 403);
        // "Rates of past allocations" can, for the whole period on the line
        send(put(url), only("PERM_RATE_PAST"), Map.of("monthlyRate", 9000), 200);
        BigDecimal billed = BigDecimal.ZERO;
        for (JsonNode l : lines(prev, "PO-PAST-1"))
            if (l.get("employeeId").asText().equals(code) && l.get("lineNumber").asText().equals("1")) billed = billed.add(l.get("amount").decimalValue());
        assertThat(billed).isEqualByComparingTo("9000");
        // it stays a finished allocation on line 1, and the person is still current on line 2
        for (JsonNode li : fetch("/api/dashboard?poNumber=PO-PAST-1").get("purchaseOrders").get(0).get("lineItems"))
            for (JsonNode u : li.get("users"))
                if (u.get("employeeId").asText().equals(code))
                    assertThat(u.get("active").asBoolean()).isEqualTo(li.get("lineItemId").asLong() == line2);
        assertThat(fetch("/api/history?type=PurchaseOrder&id=" + poId).toString()).contains("RATE_CHANGED");
    }

    @Test
    void chargeOnALineWithoutACandidateIsBilledLikeAPerson() throws Exception {
        YearMonth now = YearMonth.now(), prev = now.minusMonths(1), next = now.plusMonths(1);
        JsonNode po = newPo("PO-CHG-1", prev, next);
        long poId = po.get("id").asLong();
        long line1 = po.get("lineItems").get(0).get("id").asLong();
        String add = "/api/purchase-orders/" + poId + "/line-items/" + line1 + "/charges";
        Map<String, Object> month = Map.of("from", now.atDay(1).toString(), "to", now.atEndOfMonth().toString(),
                "monthlyAmount", 5000, "reason", "Extra hours approved by the client");

        // needs "PO line charges"
        send(post(add), as(), month, 403);
        // a reason is required, and the period must make sense
        send(post(add), as("PERM_LINE_CHARGES"), Map.of("from", now.atDay(1).toString(), "to", now.atEndOfMonth().toString(), "monthlyAmount", 5000, "reason", " "), 400);
        send(post(add), as("PERM_LINE_CHARGES"), Map.of("from", now.atDay(10).toString(), "to", now.atDay(1).toString(), "monthlyAmount", 5000, "reason", "x"), 422);

        JsonNode c = send(post(add), as("PERM_LINE_CHARGES"), month, 201);
        assertThat(c.get("total").decimalValue()).isEqualByComparingTo("5000");
        // specific dates: pro-rated by day like a person (second half of last month)
        JsonNode half = send(post(add), as("PERM_LINE_CHARGES"), Map.of("from", prev.atDay(16).toString(), "to", prev.atEndOfMonth().toString(),
                "monthlyAmount", 3000, "reason", "Handover cover"), 201);
        int days = prev.lengthOfMonth() - 15;
        BigDecimal expected = new BigDecimal("3000").multiply(BigDecimal.valueOf(days)).divide(BigDecimal.valueOf(prev.lengthOfMonth()), 2, java.math.RoundingMode.HALF_UP);
        assertThat(half.get("total").decimalValue()).isEqualByComparingTo(expected);
        assertThat(fetch("/api/purchase-orders/" + poId + "/line-charges")).hasSize(2);

        // on the month's invoice: an adjustment row with the reason, Net Monthly Pay = the line's price
        JsonNode row = lines(now, "PO-CHG-1").stream().filter(l -> "CHARGE".equals(l.get("kind").asText())).findFirst().orElseThrow();
        assertThat(row.get("amount").decimalValue()).isEqualByComparingTo("5000");
        assertThat(row.get("monthlyRate").decimalValue()).isEqualByComparingTo("10000");
        assertThat(row.get("lineNumber").asText()).isEqualTo("1");
        assertThat(row.get("adjustment").asText()).isEqualTo("ONE_OFF");
        assertThat(row.get("note").asText()).contains("Extra hours approved by the client");
        JsonNode prevRow = lines(prev, "PO-CHG-1").stream().filter(l -> "CHARGE".equals(l.get("kind").asText())).findFirst().orElseThrow();
        assertThat(prevRow.get("amount").decimalValue()).isEqualByComparingTo(expected);
        assertThat(prevRow.get("proRated").asBoolean()).isTrue();

        // it counts in the line's usage (last month's part is already used)
        JsonNode line = fetch("/api/dashboard?poNumber=PO-CHG-1").get("purchaseOrders").get(0).get("lineItems").get(0);
        assertThat(line.get("metrics").get("utilized").decimalValue()).isGreaterThanOrEqualTo(expected);
        assertThat(line.get("metrics").get("committed").decimalValue()).isGreaterThanOrEqualTo(expected.add(new BigDecimal("4000")));

        // issued invoices keep the row
        JsonNode issued = send(post("/api/invoices"), as(), Map.of("year", now.getYear(), "month", now.getMonthValue(), "poNumber", "PO-CHG-1"), 201);
        assertThat(issued.toString()).contains("Extra hours approved by the client");

        // a line with charges can't be deleted; removing a charge needs the permission
        mvc.perform(delete("/api/purchase-orders/" + poId + "/line-items/" + line1).with(as())).andExpect(status().is(422));
        String del = "/api/purchase-orders/" + poId + "/line-charges/" + half.get("id").asLong();
        mvc.perform(delete(del).with(as())).andExpect(status().isForbidden());
        mvc.perform(delete(del).with(as("PERM_LINE_CHARGES"))).andExpect(status().isNoContent());
        assertThat(lines(prev, "PO-CHG-1").stream().noneMatch(l -> "CHARGE".equals(l.get("kind").asText()))).isTrue();
        assertThat(fetch("/api/history?type=PurchaseOrder&id=" + poId).toString()).contains("PO_LINE_CHARGE_ADDED").contains("PO_LINE_CHARGE_DELETED");
    }

    /** What one person is billed in a month, per PO number. */
    private Map<String, BigDecimal> billedPerPo(YearMonth m, String code, String... pos) throws Exception {
        Map<String, BigDecimal> out = new java.util.TreeMap<>();
        for (String po : pos)
            for (JsonNode l : lines(m, po))
                if (l.get("employeeId").asText().equals(code)) out.merge(po, l.get("amount").decimalValue(), BigDecimal::add);
        return out;
    }

    @Test
    void specialUnitPriceIsBilledAndSplitAcrossPos() throws Exception {
        YearMonth now = YearMonth.now(), prev = now.minusMonths(1), next = now.plusMonths(1);
        JsonNode a = newPo("PO-SP-A", prev, next), b = newPo("PO-SP-B", prev, next);
        long lineA = a.get("lineItems").get(0).get("id").asLong();   // line price 10,000
        long lineB = b.get("lineItems").get(1).get("id").asLong();   // line price 8,000
        Map<String, Object> hire = new HashMap<>(Map.of("autoGenerateId", true, "fullName", "Special Price Person",
                "email", "special.price@example.test", "phone", "+201000000401", "role", "Developer",
                "hireDate", prev.atDay(1).toString(), "lineItemId", lineA, "unitPrice", 12000));
        // a special price on onboarding needs "POs & Vacancies"
        send(post("/api/employees"), only("PERM_EMPLOYEES_ADD", "PERM_SEE_EMPLOYEES", "PERM_SEE_POS"), hire, 403);
        JsonNode emp = send(post("/api/employees"), as(), hire, 201);
        long pk = emp.get("id").asLong();
        String code = emp.get("employeeId").asText();
        JsonNode cur = fetch("/api/employees/" + pk).get("currentAssignment");
        assertThat(cur.get("monthlyRate").decimalValue()).isEqualByComparingTo("12000");
        assertThat(cur.get("linePrice").decimalValue()).isEqualByComparingTo("10000");
        assertThat(cur.get("poId").asLong()).isEqualTo(a.get("id").asLong());

        // invoice: the line bills at most its own price (10,000); the 2,000 above it is left out and listed as an action
        JsonNode prevInvoice = fetch("/api/invoices/preview?year=" + prev.getYear() + "&month=" + prev.getMonthValue() + "&poNumber=PO-SP-A");
        JsonNode row = java.util.stream.StreamSupport.stream(prevInvoice.get("lines").spliterator(), false)
                .filter(l -> l.get("employeeId").asText().equals(code)).findFirst().orElseThrow();
        assertThat(row.get("amount").decimalValue()).isEqualByComparingTo("10000");
        assertThat(row.get("monthlyRate").decimalValue()).isEqualByComparingTo("10000");
        assertThat(row.get("note").isNull() || !row.get("note").asText().contains("pecial")).isTrue();   // nothing about it on the sheet
        JsonNode action = prevInvoice.get("actions").get(0);
        assertThat(action.get("employeeId").asText()).isEqualTo(code);
        assertThat(action.get("missingAmount").decimalValue()).isEqualByComparingTo("2000");
        assertThat(action.get("linePrice").decimalValue()).isEqualByComparingTo("10000");

        // cost split this month: 60% on PO-SP-A, 40% on PO-SP-B, of the special price
        send(post("/api/employees/" + pk + "/cost-splits"), as(), Map.of("fromMonth", now.toString(), "toMonth", now.toString(),
                "shares", List.of(Map.of("lineItemId", lineA, "amount", 7200), Map.of("lineItemId", lineB, "amount", 4800))), 201);
        Map<String, BigDecimal> split = billedPerPo(now, code, "PO-SP-A", "PO-SP-B");
        assertThat(split.get("PO-SP-A")).isEqualByComparingTo("7200");
        assertThat(split.get("PO-SP-B")).isEqualByComparingTo("4800");
        JsonNode onB = lines(now, "PO-SP-B").stream().filter(l -> l.get("employeeId").asText().equals(code)).findFirst().orElseThrow();
        assertThat(onB.get("monthlyRate").decimalValue()).isEqualByComparingTo("8000");   // PO-SP-B line's own price, not the special price

        // the price changes for the whole time: the split keeps its percentages and covers the new price
        String url = "/api/purchase-orders/" + a.get("id").asLong() + "/assignments/" + cur.get("id").asLong() + "/rate";
        send(put(url), as(), Map.of("monthlyRate", 15000), 200);
        Map<String, BigDecimal> whole = billedPerPo(now, code, "PO-SP-A", "PO-SP-B");
        assertThat(whole.get("PO-SP-A")).isEqualByComparingTo("9000");
        assertThat(whole.get("PO-SP-B")).isEqualByComparingTo("6000");

        // ...and 20,000 from the 16th: the split is divided at that date (still 60 / 40), but each line bills at most its
        // own price: PO-SP-A's 12,000 share is capped at 10,000, PO-SP-B's 8,000 share is exactly its price
        send(put(url), as(), Map.of("monthlyRate", 20000, "effectiveFrom", now.atDay(16).toString()), 200);
        int len = now.lengthOfMonth();
        BigDecimal days1 = BigDecimal.valueOf(15), days2 = BigDecimal.valueOf(len - 15), n = BigDecimal.valueOf(len);
        java.util.function.BiFunction<String, BigDecimal, BigDecimal> part = (rate, d) -> new BigDecimal(rate).multiply(d).divide(n, 6, java.math.RoundingMode.HALF_UP);
        Map<String, BigDecimal> mid = billedPerPo(now, code, "PO-SP-A", "PO-SP-B");
        assertThat(mid.get("PO-SP-A").subtract(part.apply("9000", days1).add(part.apply("10000", days2))).abs()).isLessThan(new BigDecimal("0.05"));
        assertThat(mid.get("PO-SP-B").subtract(part.apply("6000", days1).add(part.apply("8000", days2))).abs()).isLessThan(new BigDecimal("0.05"));
        JsonNode nowActions = fetch("/api/invoices/preview?year=" + now.getYear() + "&month=" + now.getMonthValue()).get("actions");
        assertThat(nowActions.toString()).contains(code);
        // next month, no split: the own line bills its 10,000; 10,000 waits for a split
        assertThat(billedPerPo(next, code, "PO-SP-A", "PO-SP-B")).containsOnlyKeys("PO-SP-A");
        assertThat(billedPerPo(next, code, "PO-SP-A").get("PO-SP-A")).isEqualByComparingTo("10000");
        JsonNode nextActions = fetch("/api/invoices/preview?year=" + next.getYear() + "&month=" + next.getMonthValue() + "&poNumber=PO-SP-A").get("actions");
        assertThat(nextActions.get(0).get("missingAmount").decimalValue()).isEqualByComparingTo("10000");
        assertThat(fetch("/api/history?type=Employee&id=" + pk).toString()).contains("special unit price (PO line price 10000)");
    }
}
