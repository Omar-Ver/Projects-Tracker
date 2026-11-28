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
                        new SimpleGrantedAuthority("PERM_POS"), new SimpleGrantedAuthority("PERM_EMPLOYEES")))).build();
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
