package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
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
import java.time.LocalDate;
import java.util.*;

import static com.poms.domain.Permission.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** The Dashboard beside its PO totals: revenue by month and target, alerts (snooze, give), run-out dates, empty seats and the PDF. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-overview-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-",
        "spring.jpa.properties.hibernate.generate_statistics=true"
})
class DashboardOverviewIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired jakarta.persistence.EntityManagerFactory emf;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf())).build();
    }

    private static final Permission[] VIEWER = {SEE_DASHBOARD, SEE_DASH_SUMMARY, SEE_DASH_PROJECTS, SEE_POS, SEE_EMPLOYEES, NOTIFY_PO_ENDING, NOTIFY_PO_LINES,
            NOTIFY_LINE_OVER_LIMIT, NOTIFY_MISSING_LWD, NOTIFY_NO_PO, NOTIFY_TEMP_IDS};

    private RequestPostProcessor as(String name, Permission... perms) {
        Set<Permission> set = EnumSet.noneOf(Permission.class);
        set.addAll(List.of(perms));
        AppUser u = users.findByUsername(name).orElseGet(() -> new AppUser(name, "QA " + name, encoder.encode("qa-pass-123"), UserRole.CUSTOM));
        u.setPermissionSet(set);
        u.setMustChangePassword(false);
        users.save(u);
        return user(name).authorities(set.stream().map(p -> new SimpleGrantedAuthority(p.authority())).toList());
    }
    private long id(String name) { return users.findByUsername(name).orElseThrow().getId(); }

    private JsonNode call(RequestPostProcessor who, MockHttpServletRequestBuilder req, Object body, int status) throws Exception {
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        var res = mvc.perform(req.with(who)).andReturn().getResponse();
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(status);
        return res.getContentAsString().isEmpty() ? null : json.readTree(res.getContentAsString());
    }
    private JsonNode overview(RequestPostProcessor who) throws Exception { return call(who, get("/api/dashboard/overview"), null, 200); }

    private static JsonNode alert(JsonNode overview, String key) {
        for (JsonNode a : overview.get("alerts")) if (a.get("key").asText().equals(key)) return a;
        return null;
    }
    /** An alert about a person or an open position: needs only the Employees section. */
    private static JsonNode anyAlert(JsonNode overview) {
        for (JsonNode a : overview.get("alerts")) if (Set.of("VACANCY", "NO_CONTRACT", "LEAVING").contains(a.get("kind").asText())) return a;
        throw new AssertionError("no alert in the demo data: " + overview.get("alerts"));
    }
    private static BigDecimal of(JsonNode amounts) {
        BigDecimal t = BigDecimal.ZERO;
        for (JsonNode v : amounts) t = t.add(v.decimalValue());
        return t;
    }

    /** Salaries are read for everyone at once: one query more than without them, however many people there are. */
    @Test
    void salariesDoNotCostAQueryPerPerson() throws Exception {
        RequestPostProcessor with = as("ov-q-net", SEE_DASHBOARD, SEE_DASH_SUMMARY, SEE_NET_REVENUE), without = as("ov-q-plain", SEE_DASHBOARD, SEE_DASH_SUMMARY);
        assertThat(queries(with) - queries(without)).isBetween(0L, 1L);
    }
    private long queries(RequestPostProcessor who) throws Exception {
        call(who, get("/api/dashboard/money"), null, 200);
        var stats = emf.unwrap(org.hibernate.SessionFactory.class).getStatistics();
        long before = stats.getPrepareStatementCount();
        call(who, get("/api/dashboard/money"), null, 200);
        return stats.getPrepareStatementCount() - before;
    }

    @Test
    void theYearHasTheSameFiguresAsTheMonthCards() throws Exception {
        RequestPostProcessor boss = as("ov-boss", SEE_DASHBOARD, SEE_DASH_SUMMARY, SEE_DASH_POS, SEE_NET_REVENUE);
        JsonNode year = call(boss, get("/api/dashboard/money"), null, 200);
        LocalDate today = LocalDate.parse(year.get("today").asText());
        assertThat(year.get("months").size()).isEqualTo(12);
        JsonNode soFar = call(boss, get("/api/dashboard/revenue-year"), null, 200);
        BigDecimal billed = BigDecimal.ZERO;
        for (int m = 1; m <= 12; m++) {
            JsonNode month = year.get("months").get(m - 1);
            assertThat(month.get("planned").asBoolean()).isEqualTo(m > today.getMonthValue());
            if (m > today.getMonthValue()) continue;
            billed = billed.add(of(month.get("revenue")));
            JsonNode net = call(boss, get("/api/dashboard/net-revenue").param("month", month.get("month").asText()), null, 200);
            BigDecimal salaries = BigDecimal.ZERO, left = BigDecimal.ZERO;
            for (JsonNode t : net.get("totals")) { salaries = salaries.add(t.get("salaries").decimalValue()); left = left.add(t.get("net").decimalValue()); }
            assertThat(of(month.get("salaries"))).isEqualByComparingTo(salaries);
            assertThat(of(month.get("revenue")).subtract(of(month.get("rewards"))).subtract(salaries)).isEqualByComparingTo(left);
        }
        assertThat(billed).isPositive().isEqualByComparingTo(of(soFar.get("totals")));
        // without "Net revenue & margin" salaries are not sent, whatever else is seen
        JsonNode plain = call(as("ov-plain", SEE_DASHBOARD, SEE_DASH_SUMMARY), get("/api/dashboard/money"), null, 200);
        assertThat(plain.get("months").get(0).get("salaries").isNull()).isTrue();
        // the figures don't depend on being given the PO list
        assertThat(of(plain.get("months").get(today.getMonthValue() - 1).get("revenue"))).isEqualByComparingTo(of(year.get("months").get(today.getMonthValue() - 1).get("revenue")));
    }

    @Test
    void theSummaryPermissionGuardsAllOfIt() throws Exception {
        RequestPostProcessor none = as("ov-none", SEE_DASHBOARD, SEE_DASH_PROJECTS);
        for (String path : List.of("money", "overview", "report.pdf", "alerts/people")) call(none, get("/api/dashboard/" + path), null, 403);
        call(none, post("/api/dashboard/alerts/snooze"), Map.of("keys", List.of("x"), "until", LocalDate.now().plusDays(2)), 403);
    }

    @Test
    void theTargetIsSetWithItsPermissionAndShownOnlyForTheWholeCompany() throws Exception {
        RequestPostProcessor setter = as("ov-target", SEE_DASHBOARD, SEE_DASH_SUMMARY, REVENUE_TARGET), viewer = as("ov-plain2", SEE_DASHBOARD, SEE_DASH_SUMMARY);
        int year = LocalDate.now().getYear();
        call(viewer, put("/api/dashboard/target"), Map.of("year", year, "currency", "USD", "monthly", 60000), 403);
        call(setter, put("/api/dashboard/target"), Map.of("year", year, "currency", "dollars", "monthly", 60000), 422);
        call(setter, put("/api/dashboard/target"), Map.of("year", year, "currency", "usd", "monthly", 60000), 204);
        call(setter, put("/api/dashboard/target"), Map.of("year", year, "currency", "USD", "monthly", 65000), 204);
        JsonNode seen = call(viewer, get("/api/dashboard/money").param("year", "" + year), null, 200);
        assertThat(seen.get("targets").get("USD").decimalValue()).isEqualByComparingTo("65000");
        assertThat(seen.get("mayTarget").asBoolean()).isFalse();
        assertThat(call(setter, get("/api/dashboard/money").param("year", "" + year), null, 200).get("mayTarget").asBoolean()).isTrue();
        assertThat(call(viewer, get("/api/dashboard/money").param("year", "" + year).param("q", "java"), null, 200).get("targets").isNull()).isTrue();
        Map<String, Object> off = new HashMap<>(Map.of("year", year, "currency", "USD")); off.put("monthly", null);
        call(setter, put("/api/dashboard/target"), off, 204);
        assertThat(call(viewer, get("/api/dashboard/money").param("year", "" + year), null, 200).get("targets").size()).isZero();
    }

    @Test
    void runOutDatesAndEmptySeats() throws Exception {
        JsonNode o = overview(as("ov-prices", SEE_DASHBOARD, SEE_DASH_SUMMARY, SEE_UNIT_PRICE, SEE_POS, SEE_EMPLOYEES));
        assertThat(o.get("runOuts").size()).isPositive();
        for (JsonNode r : o.get("runOuts")) {
            boolean before = !r.get("lastsUntil").isNull() && r.get("lastsUntil").asText().compareTo(r.get("endDate").asText()) < 0;
            assertThat(r.get("beforeEnd").asBoolean()).isEqualTo(before);
        }
        JsonNode d = call(as("ov-prices", SEE_DASHBOARD, SEE_DASH_SUMMARY, SEE_UNIT_PRICE, SEE_POS, SEE_EMPLOYEES), get("/api/dashboard"), null, 200);
        assertThat((long) o.get("seats").size()).isEqualTo(d.get("totals").get("metrics").get("openVacancies").asLong());
        for (JsonNode s : o.get("seats")) if (s.get("days").asLong() == 0 && !s.get("missed").isNull()) assertThat(s.get("missed").decimalValue()).isZero();
        // unit prices are a field of their own: without it, only the days
        for (JsonNode s : overview(as("ov-noprice", SEE_DASHBOARD, SEE_DASH_SUMMARY)).get("seats")) {
            assertThat(s.get("monthlyRate").isNull()).isTrue();
            assertThat(s.get("missed").isNull()).isTrue();
        }
        // and without the sections, no names or PO dates ahead
        JsonNode bare = overview(as("ov-noprice", SEE_DASHBOARD, SEE_DASH_SUMMARY));
        assertThat(bare.get("upcoming").size()).isZero();
        assertThat(bare.get("alerts").size()).isZero();
        String last = "";
        assertThat(o.get("upcoming").size()).isPositive();
        for (JsonNode u : o.get("upcoming")) { assertThat(u.get("date").asText()).isGreaterThanOrEqualTo(last); last = u.get("date").asText(); }
    }

    @Test
    void snoozingHidesAnAlertForThatUserOnly() throws Exception {
        RequestPostProcessor me = as("ov-snoozer", VIEWER), other = as("ov-other", VIEWER);
        JsonNode o = overview(me);
        String key = anyAlert(o).get("key").asText();
        LocalDate today = LocalDate.parse(o.get("today").asText());
        call(me, post("/api/dashboard/alerts/snooze"), Map.of("keys", List.of(key), "until", today), 422);
        call(me, post("/api/dashboard/alerts/snooze"), Map.of("keys", List.of("VACANCY:999999"), "until", today.plusDays(3)), 404);
        call(me, post("/api/dashboard/alerts/snooze"), Map.of("keys", List.of(key), "until", today.plusDays(3)), 204);
        call(me, post("/api/dashboard/alerts/snooze"), Map.of("keys", List.of(key), "until", today.plusDays(7)), 204);
        assertThat(alert(overview(me), key).get("snoozedUntil").asText()).isEqualTo(today.plusDays(7).toString());
        assertThat(alert(overview(other), key).get("snoozedUntil").isNull()).isTrue();
        call(me, post("/api/dashboard/alerts/wake"), Map.of("keys", List.of(key)), 204);
        assertThat(alert(overview(me), key).get("snoozedUntil").isNull()).isTrue();
    }

    @Test
    void anAlertGivenToAColleagueIsInTheirBellUntilItIsDone() throws Exception {
        RequestPostProcessor me = as("ov-giver", VIEWER), to = as("ov-taker", VIEWER), stranger = as("ov-stranger", VIEWER);
        as("ov-blind", SEE_DASHBOARD, SEE_DASH_SUMMARY);        // sees no employees
        as("ov-nodash", SEE_EMPLOYEES);                         // no Dashboard summary
        JsonNode a = anyAlert(overview(me));
        String key = a.get("key").asText();
        String people = call(me, get("/api/dashboard/alerts/people"), null, 200).toString();
        assertThat(people).contains("QA ov-taker").doesNotContain("QA ov-giver", "QA ov-nodash");
        call(me, post("/api/dashboard/alerts/assign"), Map.of("keys", List.of(key), "userId", id("ov-blind")), 422);
        call(me, post("/api/dashboard/alerts/assign"), Map.of("keys", List.of(key), "userId", id("ov-nodash")), 422);
        // it comes back to their list even if they had put it away
        LocalDate today = LocalDate.parse(overview(to).get("today").asText());
        call(to, post("/api/dashboard/alerts/snooze"), Map.of("keys", List.of(key), "until", today.plusDays(9)), 204);
        call(me, post("/api/dashboard/alerts/assign"), Map.of("keys", List.of(key), "userId", id("ov-taker"), "note", "please check"), 204);

        JsonNode theirs = alert(overview(to), key);
        assertThat(theirs.get("assignedToMe").asBoolean()).isTrue();
        assertThat(theirs.get("assignedBy").asText()).isEqualTo("QA ov-giver");
        assertThat(theirs.get("snoozedUntil").isNull()).isTrue();
        assertThat(alert(overview(me), key).get("assignedTo").asText()).isEqualTo("QA ov-taker");
        JsonNode bell = call(to, get("/api/actions"), null, 200).get("assigned");
        assertThat(bell.size()).isEqualTo(1);
        assertThat(bell.get(0).get("note").asText()).isEqualTo("please check");
        assertThat(call(me, get("/api/actions"), null, 200).get("assigned").size()).isZero();

        call(stranger, post("/api/dashboard/alerts/release"), Map.of("keys", List.of(key)), 204);   // not theirs: nothing happens
        assertThat(call(to, get("/api/actions"), null, 200).get("assigned").size()).isEqualTo(1);
        call(to, post("/api/dashboard/alerts/release"), Map.of("keys", List.of(key)), 204);
        assertThat(call(to, get("/api/actions"), null, 200).get("assigned").size()).isZero();
        assertThat(alert(overview(me), key).get("assignedTo").isNull()).isTrue();
    }

    @Test
    void aHiddenClientStaysHiddenInEveryPart() throws Exception {
        RequestPostProcessor admin = as("ov-admin", ADMIN), out = as("ov-outside", VIEWER);
        JsonNode all = overview(admin), d = call(admin, get("/api/dashboard"), null, 200);
        // hide the client of the first alert that is about a PO's position
        JsonNode a = null;
        for (JsonNode x : all.get("alerts")) if (x.get("kind").asText().equals("VACANCY")) { a = x; break; }
        assertThat(a).isNotNull();
        String poNumber = null, client = null;
        for (JsonNode p : d.get("purchaseOrders")) if (p.get("poId").asLong() == a.get("poId").asLong()) {
            poNumber = p.get("poNumber").asText();
            for (JsonNode pr : d.get("projects")) if (pr.get("projectId").asLong() == p.get("projectId").asLong()) client = pr.get("clientName").asText();
        }
        long clientId = 0;
        for (JsonNode c : call(admin, get("/api/clients"), null, 200)) if (c.get("name").asText().equals(client)) clientId = c.get("id").asLong();
        String key = a.get("key").asText();
        // given while they could see it, then the client is hidden: gone from their bell too
        call(admin, post("/api/dashboard/alerts/assign"), Map.of("keys", List.of(key), "userId", id("ov-outside")), 204);
        assertThat(call(out, get("/api/actions"), null, 200).get("assigned").size()).isEqualTo(1);
        call(admin, put("/api/clients/" + clientId + "/access"), Map.of("restricted", true, "userIds", List.of()), 200);
        try {
            assertThat(overview(out).toString()).doesNotContain(poNumber);
            assertThat(call(out, get("/api/actions"), null, 200).get("assigned").size()).isZero();
            assertThat(call(out, get("/api/dashboard/money"), null, 200).get("targets").isNull()).isTrue();
            call(admin, post("/api/dashboard/alerts/assign"), Map.of("keys", List.of(key), "userId", id("ov-outside")), 422);
            assertThat(pdf(out, "")).doesNotContain(poNumber, client);
        } finally {
            call(admin, put("/api/clients/" + clientId + "/access"), Map.of("restricted", false), 200);
            call(admin, post("/api/dashboard/alerts/release"), Map.of("keys", List.of(key)), 204);
        }
    }

    private String pdf(RequestPostProcessor who, String query) throws Exception {
        var res = mvc.perform(get("/api/dashboard/report.pdf" + query).with(who)).andReturn().getResponse();
        assertThat(res.getStatus()).isEqualTo(200);
        assertThat(res.getContentType()).isEqualTo("application/pdf");
        java.nio.file.Files.write(java.nio.file.Path.of("target/dashboard-report.pdf"), res.getContentAsByteArray());
        try (var doc = Loader.loadPDF(res.getContentAsByteArray())) {
            assertThat(doc.getNumberOfPages()).isEqualTo(1);
            return new PDFTextStripper().getText(doc);
        }
    }

    @Test
    void theReportIsOnePageWithTheSamePermissions() throws Exception {
        RequestPostProcessor boss = as("ov-pdf", SEE_DASHBOARD, SEE_DASH_SUMMARY, SEE_DASH_PROJECTS, SEE_NET_REVENUE, SEE_UNIT_PRICE, SEE_POS, SEE_EMPLOYEES);
        assertThat(pdf(boss, "?view=y")).contains("PO budget", "Salaries", "Net revenue", "Coming up", "Total");
        assertThat(pdf(boss, "?view=q&q=zzz-nothing")).contains("Search: zzz-nothing").doesNotContain("Total ·");
        assertThat(pdf(as("ov-pdf2", SEE_DASHBOARD, SEE_DASH_SUMMARY), "")).contains("PO budget").doesNotContain("Salaries", "Total ·", "could have billed");
        pdf(boss, "");
    }
}
