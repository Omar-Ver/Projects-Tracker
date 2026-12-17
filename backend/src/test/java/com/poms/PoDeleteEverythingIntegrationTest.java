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
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** A PO added by mistake, deleted with everything on it: the people stay and are flagged as needing a PO. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-po-purge-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class PoDeleteEverythingIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc admin, deleter;

    @BeforeEach
    void setUp() {
        for (String u : List.of("qa-purge-admin", "qa-purge-deleter")) {
            if (!users.existsByUsername(u)) {
                boolean full = u.equals("qa-purge-admin");
                AppUser a = new AppUser(u, "QA", encoder.encode("qa-pass-123"), full ? UserRole.ADMIN : UserRole.CUSTOM);
                if (!full) a.setPermissionSet(java.util.EnumSet.of(com.poms.domain.Permission.PO_EDIT, com.poms.domain.Permission.PO_LINES, com.poms.domain.Permission.PO_PRICES, com.poms.domain.Permission.POSITIONS, com.poms.domain.Permission.POSITION_PO, com.poms.domain.Permission.SPOC_DIRECTORY, com.poms.domain.Permission.DELETE, com.poms.domain.Permission.SEE_POS));
                a.setMustChangePassword(false);
                users.save(a);
            }
        }
        admin = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-purge-admin").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
        // may delete POs the normal way, but not with everything on them
        deleter = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf())
                .with(user("qa-purge-deleter").authorities(new SimpleGrantedAuthority("PERM_PO_EDIT"), new SimpleGrantedAuthority("PERM_PO_LINES"), new SimpleGrantedAuthority("PERM_PO_PRICES"), new SimpleGrantedAuthority("PERM_POSITIONS"), new SimpleGrantedAuthority("PERM_POSITION_PO"), new SimpleGrantedAuthority("PERM_SPOC_DIRECTORY"), new SimpleGrantedAuthority("PERM_DELETE"),
                        new SimpleGrantedAuthority("PERM_SEE_POS")))).build();
    }

    private JsonNode call(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    @Test
    void aPoAddedByMistakeIsDeletedWithEverythingAndItsPeopleNeedAPo() throws Exception {
        LocalDate t = clock.today().minusMonths(1);
        long projectId = call(admin, post("/api/projects"), Map.of("name", "Purge Project"), 201).get("id").asLong();
        JsonNode po = call(admin, post("/api/purchase-orders"), Map.of("poNumber", "PO-MISTAKE", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(3).withDayOfMonth(1).toString(), "endDate", t.plusMonths(8).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 1),
                        Map.of("lineNumber", "20", "description", "QA", "monthlyRate", 20000, "headcount", 1))), 201);
        long poId = po.get("id").asLong();
        JsonNode working = call(admin, post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Purge Working", "email", "purge.w@example.test",
                "phone", "+201230009901", "role", "Dev", "hireDate", t.minusMonths(2).toString(), "lineItemId", po.get("lineItems").get(0).get("id").asLong()), 201);
        JsonNode joining = call(admin, post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Purge Joining", "email", "purge.j@example.test",
                "phone", "+201230009902", "role", "QA", "hireDate", clock.today().plusDays(10).toString(), "lineItemId", po.get("lineItems").get(1).get("id").asLong()), 201);
        String invoice = call(admin, post("/api/invoices"), Map.of("year", t.getYear(), "month", t.getMonthValue(), "poNumber", "PO-MISTAKE"), 201).get("summary").get("invoiceNumber").asText();

        // what would go
        JsonNode impact = call(admin, get("/api/purchase-orders/" + poId + "/delete-everything"), null, 200);
        assertThat(impact.get("people")).hasSize(2);
        assertThat(impact.get("people").findValuesAsText("needsPo")).containsOnly("true");
        assertThat(impact.get("people").toString()).contains("\"joiningSoon\":true");
        assertThat(impact.get("invoicesDeleted").toString()).contains(invoice);

        // only with the permission, and only with the PO number typed
        call(deleter, post("/api/purchase-orders/" + poId + "/delete-everything"), Map.of("confirm", "PO-MISTAKE"), 403);
        call(admin, post("/api/purchase-orders/" + poId + "/delete-everything"), Map.of("confirm", "PO-WRONG"), 422);
        call(admin, post("/api/purchase-orders/" + poId + "/delete-everything"), Map.of("confirm", "po-mistake"), 200);

        // gone: the PO and its invoice
        call(admin, get("/api/purchase-orders/" + poId), null, 404);
        assertThat(call(admin, get("/api/invoices"), null, 200).toString()).doesNotContain(invoice);
        // stayed: both people, hired, without a PO line, and in "needs a PO"
        for (JsonNode e : List.of(working, joining)) {
            JsonNode d = call(admin, get("/api/employees/" + e.get("id").asLong()), null, 200);
            assertThat(d.get("status").asText()).isIn("HIRED", "WAITING_TO_JOIN");   // the one joining soon still is
            assertThat(d.get("currentAssignment").isNull()).isTrue();
        }
        String actions = call(admin, get("/api/actions"), null, 200).toString();
        assertThat(actions).contains(working.get("employeeId").asText()).contains(joining.get("employeeId").asText());
        assertThat(call(admin, get("/api/history").param("type", "PurchaseOrder").param("id", "" + poId), null, 200).toString()).contains("PO_DELETED_WITH_EVERYTHING");
    }
}
