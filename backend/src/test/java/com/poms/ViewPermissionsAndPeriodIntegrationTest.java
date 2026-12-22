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
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.LocalDate;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Unit price and the parts of a profile each follow their own permission; a SPOC is matched by email whatever its
 * case; a start date after the PO ends leaves the person waiting for a PO; someone who dropped the offer is not
 * counted as joining; saved filters can be shared; the period review reads what happened between two days.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-view-period-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ViewPermissionsAndPeriodIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;

    @BeforeEach
    void setUp() {
        account("qa-vp-admin", EnumSet.allOf(Permission.class));
        account("qa-vp-plain", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.SEE_DASHBOARD, Permission.SEE_POS));
        account("qa-vp-price", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.SEE_UNIT_PRICE, Permission.SEE_ACTIVE_PO, Permission.SEE_PO_HISTORY));
    }

    private void account(String name, Set<Permission> perms) {
        if (users.existsByUsername(name)) return;
        AppUser u = new AppUser(name, "QA " + name, encoder.encode("qa-pass-123"), UserRole.CUSTOM);
        u.setPermissionSet(perms);
        u.setMustChangePassword(false);
        users.save(u);
    }

    private MockMvc as(String name) {
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(name).authorities(new SimpleGrantedAuthority("PERM_SEE_EMPLOYEES")))).build();
    }

    private JsonNode call(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType("application/json").content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isBlank() ? null : json.readTree(s);
    }

    private JsonNode newPo(MockMvc admin, String number, LocalDate start, LocalDate end, String spocName, String spocEmail) throws Exception {
        long projectId = call(admin, get("/api/projects"), null, 200).get(0).get("id").asLong();
        Map<String, Object> po = new HashMap<>(Map.of("poNumber", number, "projectId", projectId, "currency", "EGP",
                "startDate", start.toString(), "endDate", end.toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 3))));
        if (spocName != null) { po.put("spocName", spocName); po.put("spocEmail", spocEmail); }
        return call(admin, post("/api/purchase-orders"), po, 201);
    }

    @Test
    void unitPriceAndProfilePartsFollowTheirOwnPermissions() throws Exception {
        MockMvc admin = as("qa-vp-admin");
        LocalDate t = clock.today();
        long line = newPo(admin, "PO-VP-1", t.minusMonths(2), t.plusMonths(10), null, null).get("lineItems").get(0).get("id").asLong();
        long pk = call(admin, post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Priced Person", "email", "priced@example.test",
                "phone", "+201240019901", "role", "Developer", "hireDate", t.minusMonths(1).toString(), "lineItemId", line), 201).get("id").asLong();

        JsonNode withPrice = call(as("qa-vp-price"), get("/api/employees/" + pk), null, 200);
        assertThat(withPrice.get("currentAssignment").get("monthlyRate").decimalValue()).isEqualByComparingTo("30000");
        assertThat(withPrice.get("poHistory").isArray()).isTrue();

        JsonNode plain = call(as("qa-vp-plain"), get("/api/employees/" + pk), null, 200);
        assertThat(plain.get("currentAssignment").isNull()).isTrue();     // no "Current active PO"
        assertThat(plain.get("poHistory")).isEmpty();                     // no "PO history log"
        for (JsonNode e : call(as("qa-vp-plain"), get("/api/employees"), null, 200))
            if (e.get("id").asLong() == pk) assertThat(e.get("billingRate") == null || e.get("billingRate").isNull()).isTrue();
        // change history and profile updates have their own permissions too
        call(as("qa-vp-plain"), get("/api/history?type=Employee&id=" + pk), null, 403);
        assertThat(call(as("qa-vp-plain"), get("/api/employees/" + pk + "/field-updates"), null, 200)).isEmpty();
    }

    @Test
    void aSpocIsMatchedByEmailWhateverItsCase() throws Exception {
        MockMvc admin = as("qa-vp-admin");
        LocalDate t = clock.today();
        newPo(admin, "PO-VP-SPOC-1", t.minusMonths(1), t.plusMonths(6), "Mona Client", "Mona.Client@Example.test");
        JsonNode second = newPo(admin, "PO-VP-SPOC-2", t.minusMonths(1), t.plusMonths(6), "M. Client", "mona.client@example.TEST");
        // the second PO joins the first SPOC instead of starting another one
        assertThat(second.get("spocName").asText()).isEqualTo("Mona Client");
        assertThat(second.get("spocEmail").asText()).isEqualTo("Mona.Client@Example.test");
    }

    @Test
    void aStartDateAfterThePoEndsLeavesThemWaitingForAPo() throws Exception {
        MockMvc admin = as("qa-vp-admin");
        LocalDate t = clock.today();
        long line = newPo(admin, "PO-VP-END", t.minusMonths(1), t.plusMonths(1), null, null).get("lineItems").get(0).get("id").asLong();
        long pk = call(admin, post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Late Joiner", "email", "late.joiner@example.test",
                "phone", "+201240019902", "role", "Developer", "hireDatePending", true, "lineItemId", line), 201).get("id").asLong();
        // moving the start past the PO end is allowed now: the PO has nothing to do with it any more
        call(admin, put("/api/employees/" + pk + "/hire-date"), Map.of("hireDate", t.plusMonths(3).toString()), 200);
        JsonNode e = call(admin, get("/api/employees/" + pk), null, 200);
        assertThat(e.get("hireDate").asText()).isEqualTo(t.plusMonths(3).toString());
        assertThat(e.get("currentAssignment").isNull()).isTrue();

        // added with a start after the PO ends: hired, holding a position that waits for a PO
        long added = call(admin, post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Much Later", "email", "much.later@example.test",
                "phone", "+201240019904", "role", "Developer", "hireDate", t.plusMonths(4).toString(), "lineItemId", line), 201).get("id").asLong();
        JsonNode a = call(admin, get("/api/employees/" + added), null, 200);
        assertThat(a.get("currentAssignment").isNull()).isTrue();
        assertThat(a.get("hireDate").asText()).isEqualTo(t.plusMonths(4).toString());
        boolean waits = false;
        for (JsonNode v : call(admin, get("/api/vacancies"), null, 200))
            if (v.get("filledByName") != null && "Much Later".equals(v.get("filledByName").asText())) waits = v.get("lineItemId").isNull();
        assertThat(waits).isTrue();

        // someone on the line whose start is moved past the PO end on the profile leaves the PO the same way
        long edited = call(admin, post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Moved Later", "email", "moved.later@example.test",
                "phone", "+201240019905", "role", "Developer", "hireDate", t.plusDays(7).toString(), "lineItemId", line), 201).get("id").asLong();
        JsonNode d = call(admin, get("/api/employees/" + edited), null, 200);
        assertThat(d.get("currentAssignment").isNull()).isFalse();
        Map<String, Object> extra = new HashMap<>();
        for (String k : List.of("shortName", "team", "recruiter", "noticePeriod", "positionBudget", "resignationReason", "resignedOn", "notes", "contractEndDate", "seniority"))
            extra.put(k, d.get(k).isNull() ? null : d.get(k).isNumber() ? d.get(k).decimalValue() : d.get(k).asText());
        Map<String, Object> b = new HashMap<>();
        for (String k : List.of("employeeId", "fullName", "email", "phone", "role", "monthlySalary", "skills", "experienceYears"))
            b.put(k, d.get(k).isNull() ? null : d.get(k).isNumber() ? d.get(k).numberValue() : d.get(k).asText());
        b.put("hireDate", t.plusMonths(5).toString());
        b.put("extra", extra);
        call(admin, put("/api/employees/" + edited), b, 200);
        JsonNode moved = call(admin, get("/api/employees/" + edited), null, 200);
        assertThat(moved.get("hireDate").asText()).isEqualTo(t.plusMonths(5).toString());
        assertThat(moved.get("currentAssignment").isNull()).isTrue();
        assertThat(moved.get("poHistory")).isEmpty();
    }

    @Test
    void someoneWhoDroppedTheOfferIsNotCountedAsJoining() throws Exception {
        MockMvc admin = as("qa-vp-admin");
        LocalDate t = clock.today();
        long line = newPo(admin, "PO-VP-DROP", t.minusMonths(1), t.plusMonths(11), null, null).get("lineItems").get(0).get("id").asLong();
        long pk = call(admin, post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Dropping Candidate", "email", "dropping@example.test",
                "phone", "+201240019903", "role", "Developer", "hireDate", t.plusDays(5).toString(), "lineItemId", line), 201).get("id").asLong();
        String month = t.plusDays(5).toString().substring(0, 7);
        assertThat(call(admin, get("/api/employees/month-events?month=" + month), null, 200).toString()).contains("\"id\":" + pk);
        call(admin, post("/api/employees/" + pk + "/drop"), Map.of("reason", "Took another offer"), 200);

        JsonNode events = call(admin, get("/api/employees/month-events?month=" + t.toString().substring(0, 7)), null, 200);
        for (JsonNode x : events) if (x.get("id").asLong() == pk) {
            for (JsonNode ev : x.get("events")) assertThat(ev.get("kind").asText()).isIn("DROPPED");
        }
        JsonNode review = call(admin, get("/api/dashboard/period?from=" + t.minusMonths(2) + "&to=" + t.plusMonths(1)), null, 200);
        assertThat(review.get("joined").toString()).doesNotContain("Dropping Candidate");
        assertThat(review.get("waitingAtEnd").toString()).doesNotContain("Dropping Candidate");
        assertThat(review.get("dropped").toString()).contains("Dropping Candidate");
        assertThat(review.get("posStarted").toString()).contains("PO-VP-DROP");
        // the period review is part of the Dashboard
        call(as("qa-vp-price"), get("/api/dashboard/period?from=" + t + "&to=" + t), null, 403);
        call(admin, get("/api/dashboard/period?from=" + t + "&to=" + t.minusDays(1)), null, 422);
    }

    @Test
    void savedFiltersCanBeSharedButOnlyTheOwnerChangesThem() throws Exception {
        MockMvc admin = as("qa-vp-admin"), plain = as("qa-vp-plain");
        JsonNode f = call(plain, post("/api/saved-filters?scope=reports"), Map.of("name", "Team view", "filters", "{}", "shared", true), 201);
        call(plain, post("/api/saved-filters?scope=reports"), Map.of("name", "Just mine", "filters", "{}"), 201);
        JsonNode seen = call(as("qa-vp-price"), get("/api/saved-filters?scope=reports"), null, 200);
        assertThat(seen.toString()).contains("Team view").doesNotContain("Just mine");
        assertThat(seen.get(0).get("mine").asBoolean()).isFalse();
        assertThat(seen.get(0).get("owner").asText()).isEqualTo("QA qa-vp-plain");
        // someone else can't unshare or delete it; an administrator may remove a shared one
        call(as("qa-vp-price"), put("/api/saved-filters/" + f.get("id").asLong() + "/shared"), Map.of("shared", false), 404);
        call(as("qa-vp-price"), delete("/api/saved-filters/" + f.get("id").asLong()), null, 404);
        call(plain, put("/api/saved-filters/" + f.get("id").asLong() + "/shared"), Map.of("shared", false), 200);
        assertThat(call(as("qa-vp-price"), get("/api/saved-filters?scope=reports"), null, 200).toString()).doesNotContain("Team view");
        call(plain, put("/api/saved-filters/" + f.get("id").asLong() + "/shared"), Map.of("shared", true), 200);
        call(admin, delete("/api/saved-filters/" + f.get("id").asLong()), null, 204);
    }

    @Test
    void dashboardPartsAndSeveralStatusesAtOnce() throws Exception {
        MockMvc admin = as("qa-vp-admin");
        JsonNode full = call(admin, get("/api/dashboard"), null, 200);
        assertThat(full.get("projects")).isNotEmpty();
        assertThat(full.get("revenue").isNull()).isFalse();
        // only "Dashboard" and the PO pages: no summary revenue, no By project
        JsonNode part = call(as("qa-vp-plain"), get("/api/dashboard"), null, 200);
        assertThat(part.get("revenue").isNull()).isTrue();
        assertThat(part.get("projects")).isEmpty();
        assertThat(part.get("purchaseOrders")).isNotEmpty();

        int hired = call(admin, get("/api/employees?status=HIRED"), null, 200).size();
        int resigned = call(admin, get("/api/employees?status=RESIGNED"), null, 200).size();
        assertThat(call(admin, get("/api/employees?status=HIRED,RESIGNED"), null, 200).size()).isEqualTo(hired + resigned);
    }
}
