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
    void newPoDefaultsToEgp() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode created = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-EGP-1", "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2026-12-31",
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 1000, "headcount", 1))), 201);
        assertThat(created.get("currency").asText()).isEqualTo("EGP");
    }
}
