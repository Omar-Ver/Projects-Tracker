package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.repository.PoLineItemRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.math.BigDecimal;
import java.util.EnumSet;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** A line that billed more than its budget: flagged on its PO and in the bell of the people ticked to be told. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-overlimit-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class LineOverLimitIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired PoLineItemRepository lineItems;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf())).build();
    }

    private RequestPostProcessor only(Permission... perms) {
        Set<Permission> set = EnumSet.noneOf(Permission.class);
        set.addAll(java.util.List.of(perms));
        String name = "qa-ol-" + Integer.toHexString(set.toString().hashCode());
        if (!users.existsByUsername(name)) {
            AppUser u = new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
            u.setPermissionSet(set);
            u.setMustChangePassword(false);
            users.save(u);
        }
        return user(name).authorities(new SimpleGrantedAuthority("PERM_SEE_POS"));
    }

    private JsonNode fetch(String url, RequestPostProcessor who) throws Exception {
        return json.readTree(mvc.perform(get(url).with(who)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    @Test
    void aLineBilledPastItsBudgetIsFlaggedAndNotified() throws Exception {
        RequestPostProcessor told = only(Permission.SEE_POS, Permission.NOTIFY_LINE_OVER_LIMIT);
        RequestPostProcessor notTold = only(Permission.SEE_POS);
        // a line that has billed something on an open PO
        JsonNode po = null, line = null;
        for (JsonNode p : fetch("/api/dashboard", told).get("purchaseOrders")) {
            if (p.get("status").asText().equals("CLOSED")) continue;
            for (JsonNode l : p.get("lineItems"))
                if (l.get("metrics").get("utilized").decimalValue().signum() > 0 && p.get("overLimitLines").asInt() == 0) { po = p; line = l; break; }
            if (line != null) break;
        }
        assertThat(line).isNotNull();
        long lineId = line.get("lineItemId").asLong();
        BigDecimal utilized = line.get("metrics").get("utilized").decimalValue();
        var li = lineItems.findById(lineId).orElseThrow();
        BigDecimal before = li.getAllocatedAmount();
        li.setAllocatedAmount(utilized.subtract(BigDecimal.ONE).max(BigDecimal.ZERO));
        lineItems.save(li);
        try {
            JsonNode after = null;
            for (JsonNode p : fetch("/api/dashboard", told).get("purchaseOrders")) if (p.get("poId").asLong() == po.get("poId").asLong()) after = p;
            assertThat(after.get("overLimitLines").asInt()).isEqualTo(1);

            JsonNode bell = fetch("/api/actions", told).get("overLimit");
            assertThat(bell.toString()).contains("\"lineItemId\":" + lineId);
            for (JsonNode o : bell) if (o.get("lineItemId").asLong() == lineId) assertThat(o.get("over").decimalValue()).isPositive();
            // not ticked: not in their bell, but the PO's own panel still shows it
            assertThat(fetch("/api/actions", notTold).get("overLimit").size()).isZero();
            assertThat(fetch("/api/actions?poId=" + po.get("poId").asLong(), notTold).get("overLimit").toString()).contains("\"lineItemId\":" + lineId);
        } finally {
            var restore = lineItems.findById(lineId).orElseThrow();
            restore.setAllocatedAmount(before);
            lineItems.save(restore);
        }
        assertThat(fetch("/api/actions", told).get("overLimit").toString()).doesNotContain("\"lineItemId\":" + lineId + ",");
    }
}
