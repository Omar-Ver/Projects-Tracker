package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.service.ClockService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.LocalDate;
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

/** A charge for a month after its PO ended: offered on the following PO's line, deducted there, recorded on both. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-afterend-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ChargeAfterPoEndIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-afterend")) {
            AppUser a = new AppUser("qa-afterend", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-afterend").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
    }

    private JsonNode call(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    @Test
    void aChargeAfterThePoEndedGoesToTheFollowingPoLine() throws Exception {
        YearMonth now = YearMonth.from(clock.today());
        long projectId = call(post("/api/projects"), Map.of("name", "After End Project"), 201).get("id").asLong();
        JsonNode oldPo = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-OLD-1", "projectId", projectId, "currency", "EGP",
                "startDate", now.minusMonths(6).atDay(1).toString(), "endDate", now.minusMonths(1).atEndOfMonth().toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2))), 201);
        JsonNode newPo = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-NEW-1", "projectId", projectId, "currency", "EGP",
                "startDate", now.atDay(1).toString(), "endDate", now.plusMonths(6).atEndOfMonth().toString(),
                "lineItems", List.of(Map.of("lineNumber", "5", "description", "QA", "monthlyRate", 20000, "headcount", 1),
                        Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2))), 201);
        long oldLine = oldPo.get("lineItems").get(0).get("id").asLong();
        long newLine10 = -1;
        for (JsonNode l : newPo.get("lineItems")) if (l.get("lineNumber").asText().equals("10")) newLine10 = l.get("id").asLong();
        long id = call(post("/api/employees"), new HashMap<>(Map.of("autoGenerateId", true, "fullName", "Nour Award", "email", "afterend@example.test",
                "phone", "+201220008881", "role", "Dev", "hireDate", now.minusMonths(3).atDay(1).toString(), "lineItemId", oldLine)), 201).get("id").asLong();

        // this month is after PO-OLD-1 ended: the answer offers PO-NEW-1 line 10 (same line number)
        Map<String, Object> reward = new HashMap<>(Map.of("amount", 5000, "month", now.toString(), "lineItemId", oldLine));
        JsonNode asked = call(post("/api/employees/" + id + "/rewards"), reward, 409);
        assertThat(asked.get("fieldErrors").get("nextLineItemId").asText()).isEqualTo(String.valueOf(newLine10));
        assertThat(asked.get("fieldErrors").get("nextLine").asText()).startsWith("PO-NEW-1 / line 10");

        // confirmed: on the new line, with what it is and where it came from
        reward.putAll(Map.of("lineItemId", newLine10, "movedFromLineItemId", oldLine, "chargeKind", "Monthly award"));
        JsonNode added = call(post("/api/employees/" + id + "/rewards"), reward, 201);
        assertThat(added.get("poNumber").asText()).isEqualTo("PO-NEW-1");
        assertThat(added.get("note").asText()).contains("Monthly award charged to PO-NEW-1 / line 10").contains("PO-OLD-1 / line 10 had ended");

        // deducted from that line: billed on PO-NEW-1 this month
        boolean onNew = false;
        for (JsonNode l : call(get("/api/invoices/preview").param("year", "" + now.getYear()).param("month", "" + now.getMonthValue()), null, 200).get("lines"))
            if ("PO-NEW-1".equals(l.get("poNumber").asText()) && "Nour Award".equals(l.get("employeeName").asText())
                    && l.get("amount").decimalValue().compareTo(new java.math.BigDecimal("5000")) == 0) onNew = true;
        assertThat(onNew).isTrue();
        // and the history of both POs says so
        String log = call(get("/api/history").param("type", "PurchaseOrder").param("id", "" + oldPo.get("id").asLong()), null, 200).toString()
                + call(get("/api/history").param("type", "PurchaseOrder").param("id", "" + newPo.get("id").asLong()), null, 200);
        assertThat(log).contains("charged to PO-NEW-1 / line 10 (this PO had ended)").contains("deducted from this line, moved from PO-OLD-1 / line 10");

        // a project with no following PO: only "keep it on the ended PO" (no suggestion)
        long other = call(post("/api/projects"), Map.of("name", "No Next PO Project"), 201).get("id").asLong();
        long lone = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-LONE-1", "projectId", other, "currency", "EGP",
                "startDate", now.minusMonths(6).atDay(1).toString(), "endDate", now.minusMonths(1).atEndOfMonth().toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2))), 201)
                .get("lineItems").get(0).get("id").asLong();
        long id2 = call(post("/api/employees"), new HashMap<>(Map.of("autoGenerateId", true, "fullName", "Lina Lone", "email", "afterend2@example.test",
                "phone", "+201220008882", "role", "Dev", "hireDate", now.minusMonths(3).atDay(1).toString(), "lineItemId", lone)), 201).get("id").asLong();
        JsonNode asked2 = call(post("/api/employees/" + id2 + "/rewards"), Map.of("amount", 1000, "month", now.toString(), "lineItemId", lone), 409);
        assertThat(asked2.get("fieldErrors").has("nextLineItemId")).isFalse();
        call(post("/api/employees/" + id2 + "/rewards"), Map.of("amount", 1000, "month", now.toString(), "lineItemId", lone, "afterPoEnd", true), 201);

        // kept on the ended PO: still taken from that line (3 months of 30000 billed + the 1000 reward)
        JsonNode dash = call(get("/api/dashboard").param("poNumber", "PO-LONE-1"), null, 200);
        JsonNode loneLine = dash.get("purchaseOrders").get(0).get("lineItems").get(0);
        assertThat(loneLine.get("metrics").get("utilized").decimalValue()).isEqualByComparingTo("91000");
        // and the consumption view runs on to the reward's month, with it counted on the line
        long lonePo = dash.get("purchaseOrders").get(0).get("poId").asLong();
        JsonNode c = call(get("/api/purchase-orders/" + lonePo + "/consumption"), null, 200);
        JsonNode lastMonth = c.get("months").get(c.get("months").size() - 1);
        assertThat(lastMonth.get("month").asText()).isEqualTo(now.toString());
        assertThat(lastMonth.get("rewards").decimalValue()).isEqualByComparingTo("1000");
        assertThat(c.get("lines").get(0).get("consumed").decimalValue()).isEqualByComparingTo("91000");
    }
}
