package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Closed-PO action list, multi-value dashboard filters, month revenue and saved filters (demo data). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-actions-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ActionsAndFiltersIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc admin, viewer;

    @BeforeEach
    void setUp() {
        for (var u : new Object[][]{{"qa-actions", UserRole.ADMIN}, {"qa-viewer", UserRole.VIEWER}}) {
            if (!users.existsByUsername((String) u[0])) {
                AppUser a = new AppUser((String) u[0], "QA", encoder.encode("qa-pass-123"), (UserRole) u[1]);
                a.setMustChangePassword(false);
                users.save(a);
            }
        }
        admin = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-actions").authorities(
                        new SimpleGrantedAuthority("PERM_PO_EDIT"), new SimpleGrantedAuthority("PERM_PO_LINES"), new SimpleGrantedAuthority("PERM_PO_PRICES"), new SimpleGrantedAuthority("PERM_POSITIONS"), new SimpleGrantedAuthority("PERM_POSITION_PO"), new SimpleGrantedAuthority("PERM_SPOC_DIRECTORY"), new SimpleGrantedAuthority("PERM_EMPLOYEES")))).build();
        viewer = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-viewer").authorities(new SimpleGrantedAuthority("ROLE_VIEWER")))).build();
    }

    private JsonNode fetch(MockMvc mvc, String url) throws Exception {
        return json.readTree(mvc.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    @Test
    void closingAPoListsItsPeopleForAction() throws Exception {
        JsonNode po = null;
        for (JsonNode p : fetch(admin, "/api/purchase-orders"))
            if (p.get("status").asText().equals("ACTIVE") && p.get("lineItems").toString().contains("\"activeAssignments\":1")) { po = p; break; }
        if (po == null) for (JsonNode p : fetch(admin, "/api/purchase-orders")) if (p.get("status").asText().equals("ACTIVE")) { po = p; break; }
        assertThat(po).isNotNull();
        long poId = po.get("id").asLong();
        admin.perform(patch("/api/purchase-orders/" + poId + "/status").contentType(MediaType.APPLICATION_JSON)
                .content("{\"status\":\"CLOSED\"}")).andExpect(status().isOk());

        JsonNode actions = fetch(viewer, "/api/actions?poId=" + poId);
        assertThat(actions.get("items").size()).isGreaterThan(0);
        for (JsonNode i : actions.get("items")) {
            assertThat(i.get("reason").asText()).isEqualTo("PO_CLOSED");
            assertThat(i.get("poNumber").asText()).isEqualTo(po.get("poNumber").asText());
        }
        assertThat(fetch(viewer, "/api/actions").get("closed").asInt()).isGreaterThanOrEqualTo(actions.get("closed").asInt());
        admin.perform(patch("/api/purchase-orders/" + poId + "/status").contentType(MediaType.APPLICATION_JSON)
                .content("{\"status\":\"ACTIVE\"}")).andExpect(status().isOk());
        assertThat(fetch(viewer, "/api/actions?poId=" + poId).toString()).doesNotContain("PO_CLOSED");
    }

    @Test
    void dashboardAcceptsSeveralStatusesAndPosAndReportsMonthRevenue() throws Exception {
        JsonNode all = fetch(viewer, "/api/dashboard");
        assertThat(all.get("revenue").get("month").asInt()).isBetween(1, 12);
        JsonNode hired = fetch(viewer, "/api/dashboard?status=HIRED");
        JsonNode vacant = fetch(viewer, "/api/dashboard?status=VACANT");
        JsonNode both = fetch(viewer, "/api/dashboard?status=HIRED,VACANT");
        int h = hired.get("totals").get("lineItemCount").asInt(), v = vacant.get("totals").get("lineItemCount").asInt();
        int b = both.get("totals").get("lineItemCount").asInt();
        assertThat(b).isGreaterThanOrEqualTo(Math.max(h, v)).isLessThanOrEqualTo(h + v);

        String a = all.get("purchaseOrders").get(0).get("poNumber").asText();
        String c = all.get("purchaseOrders").get(all.get("purchaseOrders").size() - 1).get("poNumber").asText();
        JsonNode two = fetch(viewer, "/api/dashboard?poNumber=" + a + "," + c);
        assertThat(two.get("totals").get("poCount").asInt()).isEqualTo(a.equals(c) ? 1 : 2);
        JsonNode lastMonth = fetch(viewer, "/api/dashboard?month=2000-01");
        assertThat(lastMonth.get("revenue").get("amount").decimalValue()).isEqualByComparingTo("0");
    }

    @Test
    void dashboardFiltersByClientAndAddsUpTheYearSoFar() throws Exception {
        JsonNode all = fetch(viewer, "/api/dashboard");
        JsonNode clients = all.get("facets").get("clients");
        assertThat(clients.size()).isGreaterThan(0);
        String client = clients.get(0).get("value").asText();
        JsonNode one = json.readTree(viewer.perform(get("/api/dashboard").param("client", client)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(one.get("totals").get("poCount").asInt()).isEqualTo(clients.get(0).get("pos").asInt())
                .isLessThanOrEqualTo(all.get("totals").get("poCount").asInt());
        assertThat(fetch(viewer, "/api/dashboard?client=NoSuchClient").get("totals").get("poCount").asInt()).isZero();

        // the year so far: January to this month, and this month matches the month card
        JsonNode year = fetch(viewer, "/api/dashboard/revenue-year");
        int month = all.get("revenue").get("month").asInt();
        assertThat(year.get("months").size()).isEqualTo(month);
        JsonNode thisMonth = year.get("months").get(month - 1).get("amounts");
        java.math.BigDecimal sum = java.math.BigDecimal.ZERO;
        for (JsonNode v : thisMonth) sum = sum.add(v.decimalValue());
        assertThat(sum).isEqualByComparingTo(all.get("revenue").get("amount").decimalValue());
        // the totals are the months added up, per currency
        year.get("totals").fields().forEachRemaining(e -> {
            java.math.BigDecimal s = java.math.BigDecimal.ZERO;
            for (JsonNode m : year.get("months")) if (m.get("amounts").has(e.getKey())) s = s.add(m.get("amounts").get(e.getKey()).decimalValue());
            assertThat(s).isEqualByComparingTo(e.getValue().decimalValue());
        });
        assertThat(year.get("pos").asInt()).isLessThanOrEqualTo(all.get("totals").get("poCount").asInt());
        assertThat(fetch(viewer, "/api/dashboard/revenue-year?client=NoSuchClient").get("totals").size()).isZero();
    }

    @Test
    void netRevenueTakesSalariesOffWhatIsBilled() throws Exception {
        MockMvc boss = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-actions").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
        JsonNode rev = fetch(boss, "/api/dashboard").get("revenue");
        JsonNode net = fetch(boss, "/api/dashboard/net-revenue");
        assertThat(net.get("month").asInt()).isEqualTo(rev.get("month").asInt());
        // billed + rewards across currencies = the month revenue card
        java.math.BigDecimal billed = java.math.BigDecimal.ZERO;
        for (JsonNode t : net.get("totals")) {
            billed = billed.add(t.get("billed").decimalValue()).add(t.get("rewards").decimalValue());
            assertThat(t.get("net").decimalValue()).isEqualByComparingTo(t.get("billed").decimalValue().subtract(t.get("salaries").decimalValue()));
        }
        assertThat(billed).isEqualByComparingTo(rev.get("amount").decimalValue());
        assertThat(net.get("people").size()).isGreaterThan(0);
        boolean fullMonthChecked = false;
        for (JsonNode p : net.get("people")) {
            assertThat(p.get("net").decimalValue()).isEqualByComparingTo(p.get("billed").decimalValue().subtract(p.get("salaryCost").decimalValue()));
            if (!p.get("salary").isNull() && p.get("days").asInt() == p.get("totalDays").asInt()) {
                // a whole month costs the whole salary
                assertThat(p.get("salaryCost").decimalValue()).isEqualByComparingTo(p.get("salary").decimalValue());
                fullMonthChecked = true;
            }
        }
        assertThat(fullMonthChecked).isTrue();
        // the whole period: margin = billed - salaries, to date and with what is still planned
        assertThat(net.get("period").size()).isGreaterThan(0);
        for (JsonNode pm : net.get("period")) {
            assertThat(pm.get("marginToDate").decimalValue()).isEqualByComparingTo(pm.get("billedToDate").decimalValue().subtract(pm.get("salariesToDate").decimalValue()));
            assertThat(pm.get("projectedMargin").decimalValue()).isEqualByComparingTo(pm.get("marginToDate").decimalValue()
                    .add(pm.get("billedPlanned").decimalValue()).subtract(pm.get("salariesPlanned").decimalValue()));
            assertThat(pm.get("billedToDate").decimalValue()).isPositive();
        }
        // roles without "See margins" don't get it
        if (!users.existsByUsername("qa-no-margins")) {
            AppUser u = new AppUser("qa-no-margins", "QA", encoder.encode("qa-pass-123"), UserRole.VIEWER);
            u.setMustChangePassword(false);
            u.setPermissionSet(java.util.EnumSet.of(com.poms.domain.Permission.SEE_DASHBOARD, com.poms.domain.Permission.SEE_POS, com.poms.domain.Permission.SEE_MARGINS, com.poms.domain.Permission.SEE_SALARY));
            users.save(u);
        }
        MockMvc noMargins = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-no-margins").authorities(new SimpleGrantedAuthority("PERM_SEE_DASHBOARD")))).build();
        noMargins.perform(get("/api/dashboard/net-revenue")).andExpect(status().isForbidden());
        // presets never include it: a viewer (who sees margins and salaries) doesn't get it either
        viewer.perform(get("/api/dashboard/net-revenue")).andExpect(status().isForbidden());
        assertThat(com.poms.domain.UserRole.VIEWER.defaults()).doesNotContain(com.poms.domain.Permission.SEE_NET_REVENUE, com.poms.domain.Permission.SEE_NET_REVENUE_PEOPLE);
        // ticked without "per person": the totals, but nobody's details
        if (!users.existsByUsername("qa-net-totals")) {
            AppUser u = new AppUser("qa-net-totals", "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
            u.setMustChangePassword(false);
            u.setPermissionSet(java.util.EnumSet.of(com.poms.domain.Permission.SEE_DASHBOARD, com.poms.domain.Permission.SEE_POS, com.poms.domain.Permission.SEE_NET_REVENUE));
            users.save(u);
        }
        MockMvc totalsOnly = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-net-totals").authorities(new SimpleGrantedAuthority("PERM_SEE_DASHBOARD")))).build();
        JsonNode t = fetch(totalsOnly, "/api/dashboard/net-revenue");
        assertThat(t.get("people").size()).isZero();
        assertThat(t.get("totals").get(0).get("net").decimalValue()).isEqualByComparingTo(net.get("totals").get(0).get("net").decimalValue());
    }


    @Test
    void employeeListSaysWhatEachProfileIsMissing() throws Exception {
        MockMvc boss = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-actions").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
        JsonNode all = fetch(boss, "/api/employees");
        assertThat(all.size()).isGreaterThan(0);
        // only the main details count: recruiter, notice period, experience and skills are optional
        assertThat(all.toString()).doesNotContain("\"RECRUITER\"").doesNotContain("\"NOTICE_PERIOD\"").doesNotContain("\"EXPERIENCE\"").doesNotContain("\"SKILLS\"");
        for (JsonNode e : all) {
            java.util.List<String> m = new java.util.ArrayList<>();
            e.get("missing").forEach(x -> m.add(x.asText()));
            assertThat(m.contains("SALARY")).isEqualTo(e.get("monthlySalary").isNull());
            assertThat(m.contains("POSITION_BUDGET")).isEqualTo(e.get("positionBudget").isNull());
            assertThat(m.contains("TEAM")).isEqualTo(e.get("team").isNull() || e.get("team").asText().isBlank());
            assertThat(m.contains("EMPLOYEE_ID")).isEqualTo(e.get("systemEmployeeId").asBoolean());
        }
        // someone who can't see salaries, budgets or contacts isn't told those are missing
        if (!users.existsByUsername("qa-no-salary")) {
            AppUser u = new AppUser("qa-no-salary", "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
            u.setMustChangePassword(false);
            u.setPermissionSet(java.util.EnumSet.of(com.poms.domain.Permission.SEE_EMPLOYEES));
            users.save(u);
        }
        MockMvc limited = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-no-salary").authorities(new SimpleGrantedAuthority("PERM_SEE_EMPLOYEES")))).build();
        String seen = fetch(limited, "/api/employees").toString();
        assertThat(seen).doesNotContain("\"SALARY\"").doesNotContain("\"POSITION_BUDGET\"").doesNotContain("\"EMAIL\"").doesNotContain("\"PHONE\"");
    }
    @Test
    void savedFiltersArePersonal() throws Exception {
        String body = json.writeValueAsString(Map.of("name", "My hires", "filters", "{\"statuses\":[\"HIRED\"]}"));
        JsonNode saved = json.readTree(viewer.perform(post("/api/saved-filters?scope=dashboard").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        // same name replaces instead of duplicating
        viewer.perform(post("/api/saved-filters?scope=dashboard").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("name", "my hires", "filters", "{\"statuses\":[\"HIRED\",\"VACANT\"]}")))).andExpect(status().isCreated());
        JsonNode mine = fetch(viewer, "/api/saved-filters?scope=dashboard");
        assertThat(mine.size()).isEqualTo(1);
        assertThat(mine.get(0).get("filters").asText()).contains("VACANT");
        assertThat(fetch(admin, "/api/saved-filters?scope=dashboard").size()).isZero();
        admin.perform(delete("/api/saved-filters/" + saved.get("id").asLong())).andExpect(status().isNotFound());
        viewer.perform(delete("/api/saved-filters/" + saved.get("id").asLong())).andExpect(status().isNoContent());
    }
}
