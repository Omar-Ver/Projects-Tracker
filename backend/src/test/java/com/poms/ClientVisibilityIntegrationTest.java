package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.service.ClockService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;
import java.util.zip.ZipInputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/**
 * A restricted client is invisible, everywhere, to a user who holds every permission but administrator, and complete for a chosen one.
 * Demo data: Northwind Bank (Atlas, PO-...-001, most of the staff) is restricted; Elena moved from it to Fabrikam, so she stays visible.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-visibility-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ClientVisibilityIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired JdbcTemplate jdbc;
    @Autowired ClockService clock;

    private static final int YEAR = LocalDate.now().getYear();
    /** Anything that would give the restricted client away. */
    private static final List<String> SECRET = List.of("Northwind", "Atlas Digital", "PO-" + YEAR + "-001",
            "Sarah Mitchell", "David Chen", "James O'Connor", "Priya Sharma", "Lucas Martin", "Olivia Wilson",
            "EMP-1001", "EMP-1002", "EMP-1003", "EMP-1004", "EMP-1009", "EMP-1010", "sarah.mitchell", "Sally Secret", "Hidden charge", "Hidden reward");

    private MockMvc admin, outsider, chosen;
    private long northwind;

    @BeforeEach
    void setUp() throws Exception {
        Set<Permission> all = EnumSet.allOf(Permission.class);
        all.remove(Permission.ADMIN);
        account("vis-outsider", all, UserRole.CUSTOM);
        account("vis-chosen", all, UserRole.CUSTOM);
        account("vis-admin", null, UserRole.ADMIN);
        admin = as("vis-admin"); outsider = as("vis-outsider"); chosen = as("vis-chosen");
        northwind = jdbc.queryForObject("SELECT id FROM clients WHERE name = 'Northwind Bank'", Long.class);
        restrict(true, List.of(id("vis-chosen")));
    }

    private long id(String user) { return jdbc.queryForObject("SELECT id FROM app_users WHERE username = ?", Long.class, user); }
    private long employee(String code) { return jdbc.queryForObject("SELECT id FROM employees WHERE employee_id = ?", Long.class, code); }

    private void restrict(boolean on, List<Long> who) throws Exception {
        call(admin, put("/api/clients/" + northwind + "/access"), Map.of("restricted", on, "userIds", who), 200);
    }

    private void account(String name, Set<Permission> perms, UserRole role) {
        if (users.existsByUsername(name)) return;
        AppUser u = new AppUser(name, name, encoder.encode("qa-pass-123"), role);
        if (perms != null) u.setPermissionSet(perms);
        u.setMustChangePassword(false);
        users.save(u);
    }

    private MockMvc as(String name) {
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf()).with(user(name))).build();
    }

    private String text(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType("application/json").content(json.writeValueAsString(body));
        var res = mvc.perform(req).andReturn();
        byte[] b = res.getResponse().getContentAsByteArray();
        String s = b.length > 1 && b[0] == 'P' && b[1] == 'K' ? unzip(b) : new String(b, StandardCharsets.UTF_8);
        assertThat(res.getResponse().getStatus()).as(res.getRequest().getMethod() + " " + res.getRequest().getRequestURI() + " -> " + s).isEqualTo(expected);
        return s;
    }

    private JsonNode call(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        String s = text(mvc, req, body, expected);
        return s.isBlank() ? null : json.readTree(s);
    }

    private static String unzip(byte[] b) throws Exception {
        StringBuilder s = new StringBuilder();
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(b))) {
            while (z.getNextEntry() != null) s.append(new String(z.readAllBytes(), StandardCharsets.UTF_8).replace("&apos;", "'")).append('\n');
        }
        return s.toString();
    }

    private void silent(String where, String body) { silent(where, body, SECRET); }

    private void silent(String where, String body, List<String> secret) {
        for (String w : secret) assertThat(body.toLowerCase(Locale.ROOT)).as(where).doesNotContain(w.toLowerCase(Locale.ROOT));
    }

    /** Every list, summary, report and export in the app. */
    private Map<String, String> everything(MockMvc mvc) throws Exception {
        LocalDate t = LocalDate.now();
        String ym = "year=" + t.getYear() + "&month=" + t.getMonthValue(), from = t.minusYears(1).toString(), to = t.plusYears(1).toString();
        Map<String, String> out = new LinkedHashMap<>();
        for (String u : List.of("/api/clients", "/api/projects", "/api/purchase-orders", "/api/employees", "/api/employees?q=sarah", "/api/vacancies",
                "/api/teams", "/api/spocs", "/api/dashboard", "/api/dashboard/revenue-year", "/api/dashboard/net-revenue",
                "/api/dashboard/period?from=" + from + "&to=" + to, "/api/actions", "/api/actions/lwd-reminders", "/api/actions/hire-date-reminders",
                "/api/audit", "/api/invoices", "/api/invoices/preview?" + ym, "/api/invoices/preview/export?" + ym, "/api/invoices/billing-state?" + ym,
                "/api/rewards", "/api/rehire-requests", "/api/saved-filters?scope=dashboard", "/api/employees/month-events?month=" + t.minusMonths(1).toString().substring(0, 7),
                "/api/employees/replacement-candidates", "/api/employees/renewals", "/api/reports/options",
                "/api/allocation-options?includeFull=true", "/api/allocation-options?includeFull=true&forHistory=true", "/api/allocation-options?withoutPo=true"))
            out.put(u, text(mvc, get(u), null, 200));
        // picked rows: every id there is, also the ones this user was never shown
        String ids = String.join(",", jdbc.queryForList("SELECT id FROM employees", String.class)), invoiceIds = String.join(",", jdbc.queryForList("SELECT id FROM invoices", String.class));
        for (String u : List.of("/api/employees/renewals/xlsx?ids=" + ids, "/api/employees/export?ids=" + ids, "/api/invoices/bulk-export?format=csv&ids=" + invoiceIds)) {
            var res = mvc.perform(get(u)).andReturn().getResponse();
            byte[] b = res.getContentAsByteArray();
            assertThat(res.getStatus()).as(u).isIn(200, 404, 422);   // refused whole, or only what they may see
            out.put(u, b.length > 1 && b[0] == 'P' && b[1] == 'K' ? unzip(b) : new String(b, StandardCharsets.UTF_8));
        }
        out.put("export picked", text(mvc, post("/api/exports/excel"), Map.of("source", "EMPLOYEES", "ids", List.of(ids.split(","))), 200));
        for (JsonNode d : call(mvc, get("/api/reports/options"), null, 200).get("datasets")) {
            String key = d.get("key").asText();
            List<String> groups = new ArrayList<>();
            d.get("groupBys").forEach(g -> groups.add(g.get("key").asText()));
            if (groups.isEmpty()) groups.add("");
            for (String g : groups) {
                Map<String, Object> req = new HashMap<>(Map.of("dataset", key, "from", from, "to", to));
                if (!g.isEmpty()) req.put("groupBy", g);
                out.put("report " + key + "/" + g, text(mvc, post("/api/reports/run"), req, 200));
                out.put("report xlsx " + key + "/" + g, text(mvc, post("/api/reports/export"), req, 200));
            }
        }
        for (String source : List.of("EMPLOYEES", "VACANCIES", "RENEWALS"))
            out.put("export " + source, text(mvc, post("/api/exports/excel"), Map.of("source", source), 200));
        return out;
    }

    @Test
    void nothingOfARestrictedClientReachesAnOutsider() throws Exception {
        // an issued invoice, a history entry and a reward on the restricted side
        LocalDate t = LocalDate.now();
        long atlas = jdbc.queryForObject("SELECT id FROM projects WHERE name = 'Atlas Digital Banking'", Long.class);
        long sarah = employee("EMP-1001"), elena = employee("EMP-1007");
        long po = jdbc.queryForObject("SELECT id FROM purchase_orders WHERE project_id = ?", Long.class, atlas);
        long line = jdbc.queryForObject("SELECT MIN(id) FROM po_line_items WHERE purchase_order_id = ?", Long.class, po);
        LocalDate billed3 = t.minusMonths(3);
        String number = call(admin, post("/api/invoices"), Map.of("year", billed3.getYear(), "month", billed3.getMonthValue(), "projectId", atlas, "poNumber", "PO-" + YEAR + "-001"), 201)
                .get("summary").get("invoiceNumber").asText();
        call(admin, post("/api/employees/" + sarah + "/notes"), Map.of("text", "Atlas Digital private note"), 201);

        String month = t.toString().substring(0, 7);
        jdbc.update("UPDATE employees SET contract_end_date = ? WHERE id = ?", t.withDayOfMonth(t.lengthOfMonth()), sarah);
        call(admin, post("/api/employees/" + sarah + "/rewards"), Map.of("amount", 100, "month", month, "lineItemId", line, "note", "Hidden reward"), 201);
        call(admin, post("/api/purchase-orders/" + po + "/line-items/" + line + "/charges"), Map.of("from", t.withDayOfMonth(1), "to", t.withDayOfMonth(28), "monthlyAmount", 50, "reason", "Hidden charge"), 201);
        jdbc.update("UPDATE projects SET spoc_name = 'Sally Secret' WHERE id = ?", atlas);
        call(admin, post("/api/spocs"), Map.of("name", "Sally Secret"), 201);
        call(admin, post("/api/saved-filters"), Map.of("name", "Shared", "filters", "{\"project\":\"Atlas Digital Banking\"}", "shared", true), 201);
        call(admin, put("/api/employees/" + employee("EMP-1009") + "/blacklist"), Map.of("reason", "test"), 200);
        outsiderCannotAskFor(employee("EMP-1009"), t);
        call(admin, post("/api/rehire-requests"), Map.of("employeePk", employee("EMP-1009"), "source", "REHIRE", "rehire", Map.of("hireDate", t.plusDays(5)), "summary", "back"), 200);

        // the sweep is worth something only if the same calls do show it to those who may see it
        Map<String, String> full = everything(admin), mine = everything(outsider), theirs = everything(chosen);
        for (String u : List.of("/api/clients", "/api/projects", "/api/purchase-orders", "/api/employees", "/api/vacancies", "/api/dashboard", "/api/audit",
                "/api/actions", "/api/reports/options", "report employees/", "report xlsx employees/", "export EMPLOYEES", "export VACANCIES"))
            for (Map<String, String> m : List.of(full, theirs))
                assertThat(SECRET.stream().anyMatch(m.get(u)::contains)).as("shown in " + u).isTrue();
        assertThat(theirs.get("/api/invoices")).contains(number);
        List<String> proveNothing = new ArrayList<>();
        full.forEach((k, v) -> { if (SECRET.stream().noneMatch(v::contains)) proveNothing.add(k); });
        String events = "/api/employees/month-events?month=" + t.minusMonths(1).toString().substring(0, 7), lucas = "\"id\":" + employee("EMP-1010") + ",";   // ids only
        assertThat(theirs.get(events)).contains(lucas);
        assertThat(mine.get(events)).doesNotContain(lucas);
        // only totals without names, and reminders the caller sets for themselves
        assertThat(proveNothing).allMatch(k -> k.equals("/api/teams") || k.equals(events) || k.contains("-reminders") || k.matches("report (xlsx )?(workforce/(month|team|role)|billing/month)"));
        for (var e : mine.entrySet()) {
            silent(e.getKey(), e.getValue());
            assertThat(e.getValue()).as(e.getKey()).doesNotContain(number);
        }
        assertThat(mine.get("/api/employees")).contains("Elena Rossi", "Ahmed Hassan");   // the rest is all there
        assertThat(mine.get("/api/clients")).contains("Fabrikam", "Contoso");

        // totals are of what they see, nothing more
        double billed = 0, seen = 0;
        for (JsonNode p : json.readTree(full.get("/api/purchase-orders"))) if (!p.get("poNumber").asText().endsWith("-001")) billed += p.get("totalValue").asDouble();
        for (JsonNode p : json.readTree(mine.get("/api/purchase-orders"))) seen += p.get("totalValue").asDouble();
        assertThat(seen).isEqualTo(billed);

        // by id: not found, whatever is asked, also with an oddly written address
        long invoice = jdbc.queryForObject("SELECT MAX(id) FROM invoices", Long.class);
        long vacancy = jdbc.queryForObject("SELECT MIN(id) FROM vacant_positions WHERE line_item_id IN (SELECT id FROM po_line_items WHERE purchase_order_id = ?)", Long.class, po);
        for (String u : List.of("/api/clients/" + northwind, "/api/clients/" + northwind + "/logo", "/api/purchase-orders/" + po, "/api/purchase-orders/" + po + "/consumption",
                "/api/purchase-orders/" + po + "/line-charges", "/api/po-lines/" + line + "/occupancy", "/api/invoices/" + invoice, "/api/invoices/" + invoice + "/export",
                "/api/employees/" + sarah, "/api/employees/" + sarah + "/notes", "/api/employees/" + sarah + "/attachments", "/api/employees/" + sarah + "/documents",
                "/api/employees/" + sarah + "/field-updates", "/api/employees/" + sarah + "/salary-changes", "/api/employees/" + sarah + "/rewards",
                "/api/employees/" + sarah + "/cost-splits", "/api/employees/" + sarah + "/employment-periods", "/api/employees/%3" + String.valueOf(sarah).charAt(0) + String.valueOf(sarah).substring(1) + "/notes")) {
            silent(u, text(outsider, get(java.net.URI.create(u)), null, 404));
            if (!u.endsWith("/logo") && !u.contains("%")) text(chosen, get(u), null, 200);
        }
        for (String h : List.of("type=Employee&id=" + sarah, "type=Client&id=" + northwind, "type=PurchaseOrder&id=" + po, "type=Project&id=" + atlas, "type=Invoice&id=" + invoice))
            silent(h, text(outsider, get("/api/history?" + h), null, 200));

        // nor by changing it, or naming it in a request about something else
        text(outsider, put("/api/clients/" + northwind), Map.of("name", "Mine now"), 404);
        text(outsider, delete("/api/projects/" + atlas), null, 404);
        text(outsider, delete("/api/vacancies/" + vacancy), null, 404);
        text(outsider, delete("/api/invoices/" + invoice), null, 404);
        for (var body : List.of(Map.of("year", t.getYear(), "month", t.getMonthValue(), "projectId", atlas)))
            silent("issue", outsider.perform(post("/api/invoices").contentType("application/json").content(json.writeValueAsString(body))).andReturn().getResponse().getContentAsString());
        int before = jdbc.queryForObject("SELECT COUNT(*) FROM vacant_positions", Integer.class);
        var tried = outsider.perform(post("/api/vacancies").contentType("application/json").content(json.writeValueAsString(
                Map.of("lineItemId", line, "role", "Spy", "count", 1, "projectId", atlas)))).andReturn().getResponse();
        assertThat(tried.getStatus()).isBetween(400, 499);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM vacant_positions", Integer.class)).isEqualTo(before);

        // Elena works for a visible client now: her record opens, without her time at the restricted one
        silent("elena", text(outsider, get("/api/employees/" + elena), null, 200));
        assertThat(text(chosen, get("/api/employees/" + elena), null, 200)).contains("PO-" + YEAR + "-001");
        text(outsider, delete("/api/employees/" + elena), null, 422);   // part of her history isn't theirs to delete
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM employees WHERE id = ?", Integer.class, elena)).isEqualTo(1);
    }

    private void outsiderCannotAskFor(long hidden, LocalDate t) throws Exception {
        silent("rehire request", text(outsider, post("/api/rehire-requests"), Map.of("employeePk", hidden, "source", "REHIRE", "rehire", Map.of("hireDate", t.plusDays(5)), "summary", "back"), 404));
    }

    /** The other way round: Elena is at the restricted client now, but her earlier time on a visible PO stays part of that PO. */
    @Test
    void someoneWhoMovedToARestrictedClientKeepsTheirDetailsPrivate() throws Exception {
        restrict(false, List.of());
        long fabrikam = jdbc.queryForObject("SELECT id FROM clients WHERE name = 'Fabrikam Retail'", Long.class), elena = employee("EMP-1007");
        jdbc.update("UPDATE employees SET monthly_salary = 6789.13, position_budget = 7891.13 WHERE id = ?", elena);
        call(admin, put("/api/clients/" + fabrikam + "/access"), Map.of("restricted", true, "userIds", List.of(id("vis-chosen"))), 200);
        try {
            List<String> secret = List.of("Fabrikam", "Orion Data", "PO-" + YEAR + "-003", "Ahmed Hassan", "EMP-1008", "6789.13", "7891.13", "elena.rossi@", "555 1007");
            assertThat(text(chosen, get("/api/employees"), null, 200)).contains("6789.13", "Orion Data");
            Map<String, String> mine = everything(outsider);
            for (JsonNode p : json.readTree(mine.get("/api/purchase-orders"))) {
                String u = "/api/purchase-orders/" + p.get("id").asLong();
                for (String s : List.of("", "/consumption", "/line-charges", "/position-budget-suggestions", "/delete-everything")) mine.put(u + s, text(outsider, get(u + s), null, 200));
                for (JsonNode l : p.get("lineItems")) { String o = "/api/po-lines/" + l.get("id").asLong() + "/occupancy"; mine.put(o, text(outsider, get(o), null, 200)); }
            }
            for (JsonNode e : json.readTree(mine.get("/api/employees"))) {
                String u = "/api/employees/" + e.get("id").asLong();
                for (String s : List.of("", "/notes", "/rewards", "/salary-changes", "/field-updates", "/employment-periods", "/cost-splits", "/attachments", "/documents", "/rehire-requests"))
                    mine.put(u + s, text(outsider, get(u + s), null, 200));
                mine.put(u + "/options", outsider.perform(get(u + "/cost-splits/options")).andReturn().getResponse().getContentAsString());
                mine.put(u + "/history", text(outsider, get("/api/history?type=Employee&id=" + e.get("id").asLong()), null, 200));
            }
            for (var e : mine.entrySet()) silent(e.getKey(), e.getValue(), secret);
            assertThat(mine.get("/api/employees")).doesNotContain("Elena");
            text(outsider, get("/api/employees/" + elena), null, 404);

            // one invoice over both clients: hidden from them, and the visible PO still can't be billed twice
            LocalDate m = LocalDate.now().minusMonths(2);
            Map<String, Object> month = Map.of("year", m.getYear(), "month", m.getMonthValue());
            String number = call(admin, post("/api/invoices"), month, 201).get("summary").get("invoiceNumber").asText();
            assertThat(text(outsider, get("/api/invoices"), null, 200)).doesNotContain(number);
            silent("second invoice", text(outsider, post("/api/invoices"), month, 409), secret);
        } finally { call(admin, put("/api/clients/" + fabrikam + "/access"), Map.of("restricted", false), 200); }
    }

    /** A new position without a PO at the restricted client decides, not an ended allocation elsewhere. */
    @Test
    void thePositionSomeoneHoldsNowDecides() throws Exception {
        long michael = employee("EMP-1006"), atlas = jdbc.queryForObject("SELECT id FROM projects WHERE name = 'Atlas Digital Banking'", Long.class);
        text(outsider, get("/api/employees/" + michael), null, 200);
        jdbc.update("UPDATE employees SET status = 'HIRED', last_working_day = NULL WHERE id = ?", michael);
        jdbc.update("INSERT INTO vacant_positions (status, job_role, project_id, filled_by_employee_id, available_from, created_at) VALUES ('FILLED', 'Analyst', ?, ?, CURRENT_DATE, CURRENT_TIMESTAMP)", atlas, michael);
        try { text(outsider, get("/api/employees/" + michael), null, 404); }
        finally {
            jdbc.update("DELETE FROM vacant_positions WHERE filled_by_employee_id = ?", michael);
            jdbc.update("UPDATE employees SET status = 'RESIGNED', last_working_day = ? WHERE id = ?", LocalDate.now().minusMonths(2), michael);
        }
    }

    @Test
    void aTakenValueIsRefusedWithoutSayingWhose() throws Exception {
        for (String q : List.of("email=sarah.mitchell@example.com", "employeeId=EMP-1001", "phone=+15550101001")) {
            String s = text(outsider, get("/api/employees/check-unique?" + q), null, 200);
            assertThat(s).as(q).contains("a client you don't have access to");
            assertThat(s).doesNotContain("Sarah");
        }
        assertThat(text(chosen, get("/api/employees/check-unique?email=sarah.mitchell@example.com"), null, 200)).contains("Sarah");
        // a PO number in use at the hidden client is refused, saying no more than that
        long helios = jdbc.queryForObject("SELECT id FROM projects WHERE name = 'Helios ERP Migration'", Long.class);
        String po = text(outsider, post("/api/purchase-orders"), Map.of("poNumber", "PO-" + YEAR + "-001", "projectId", helios, "startDate", LocalDate.now(), "endDate", LocalDate.now().plusYears(1),
                "currency", "USD", "lineItems", List.of(Map.of("lineNumber", "10", "description", "x", "monthlyRate", 100, "headcount", 1))), 409);
        assertThat(po).doesNotContain("Atlas").doesNotContain("Northwind");
        // the same client name can't be created twice, nor can a project be put under a client they don't see
        String dup = outsider.perform(post("/api/clients").contentType("application/json").content("{\"name\":\"northwind BANK\"}")).andReturn().getResponse().getContentAsString();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM clients WHERE LOWER(name) = 'northwind bank'", Integer.class)).isEqualTo(1);
        assertThat(dup).doesNotContain("Atlas");
        int projects = jdbc.queryForObject("SELECT COUNT(*) FROM projects", Integer.class);
        for (Map<String, Object> b : List.<Map<String, Object>>of(Map.of("name", "Spy", "clientName", "Northwind Bank"), Map.of("name", "Spy", "clientId", northwind)))
            assertThat(outsider.perform(post("/api/projects").contentType("application/json").content(json.writeValueAsString(b))).andReturn().getResponse().getStatus()).isBetween(400, 499);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM projects", Integer.class)).isEqualTo(projects);
    }

    @Test
    void whoMayChooseAndItFailsClosed() throws Exception {
        // without "Client visibility": neither seen nor changed, even by someone who may edit clients
        account("vis-editor", EnumSet.of(Permission.SEE_PROJECTS, Permission.PROJECTS), UserRole.CUSTOM);
        MockMvc editor = as("vis-editor");
        text(editor, get("/api/clients/" + northwind + "/access"), null, 403);
        text(editor, get("/api/clients/access-choices"), null, 403);
        text(editor, put("/api/clients/" + northwind + "/access"), Map.of("restricted", false), 403);
        // with it: for the clients they see, and they can't lock themselves out
        long outsiderId = id("vis-outsider"), chosenId = id("vis-chosen");
        text(outsider, put("/api/clients/" + northwind + "/access"), Map.of("restricted", false), 404);
        text(outsider, get("/api/clients/" + northwind + "/access"), null, 404);
        String choices = text(chosen, get("/api/clients/access-choices"), null, 200);
        assertThat(choices).contains("vis-outsider").doesNotContain("vis-admin").doesNotContain("permissions").contains("\"roles\":[{").doesNotContain("\"name\":\"Administrator\"");
        assertThat(text(chosen, put("/api/clients/" + northwind + "/access"), Map.of("restricted", true, "userIds", List.of(outsiderId)), 200)).contains("" + outsiderId, "" + chosenId);
        text(outsider, get("/api/clients/" + northwind), null, 200);
        restrict(true, List.of(chosenId));
        text(admin, put("/api/clients/" + northwind + "/access"), Map.of("restricted", true, "userIds", List.of(999999)), 422);

        // renaming or otherwise editing the client leaves its privacy alone
        text(chosen, put("/api/clients/" + northwind), Map.of("name", "Northwind Bank", "notes", "edited"), 200);
        assertThat(call(admin, get("/api/clients/" + northwind + "/access"), null, 200).get("restricted").asBoolean()).isTrue();
        text(outsider, get("/api/clients/" + northwind), null, 404);

        // removing the last person leaves administrators only, it doesn't open it to everyone; so does deleting their account
        restrict(true, List.of());
        text(chosen, get("/api/clients/" + northwind), null, 404);
        text(admin, get("/api/clients/" + northwind), null, 200);
        account("vis-leaver", EnumSet.of(Permission.SEE_PROJECTS), UserRole.CUSTOM);
        restrict(true, List.of(id("vis-leaver")));
        text(as("vis-leaver"), get("/api/clients/" + northwind), null, 200);
        text(admin, delete("/api/users/" + id("vis-leaver")), null, 204);
        text(outsider, get("/api/clients/" + northwind), null, 404);

        restrict(false, List.of());
        text(outsider, get("/api/clients/" + northwind), null, 200);
        assertThat(text(outsider, get("/api/employees"), null, 200)).contains("Sarah Mitchell");
    }

    /** A chosen role: whoever has it sees the client, from the moment they get the role until they lose it. */
    @Test
    void aRoleCanBeChosenBesideUsers() throws Exception {
        String access = "/api/clients/" + northwind + "/access", client = "/api/clients/" + northwind;
        long team = call(admin, post("/api/roles"), Map.of("name", "Northwind team", "permissions", List.of("SEE_PROJECTS", "SEE_EMPLOYEES", "CLIENT_ACCESS")), 201).get("id").asLong();
        long other = call(admin, post("/api/roles"), Map.of("name", "Other team", "permissions", List.of("SEE_PROJECTS")), 201).get("id").asLong();
        long tina = call(admin, post("/api/users"), Map.of("username", "vis-tina", "fullName", "Tina Team", "roleId", team), 201).get("user").get("id").asLong();
        jdbc.update("UPDATE app_users SET must_change_password = FALSE WHERE id = ?", tina);
        MockMvc member = as("vis-tina");
        text(member, get(client), null, 404);

        call(admin, put(access), Map.of("restricted", true, "userIds", List.of(), "roleIds", List.of(team)), 200);
        text(member, get(client), null, 200);
        assertThat(text(member, get("/api/employees"), null, 200)).contains("Sarah Mitchell");
        text(chosen, get(client), null, 404);
        text(outsider, get(client), null, 404);
        assertThat(jdbc.queryForObject("SELECT details FROM audit_log WHERE action = 'CLIENT_ACCESS_CHANGED' ORDER BY id DESC LIMIT 1", String.class)).contains("the role Northwind team");
        // already in through their role, so not added by name; taking the role off adds them instead of locking them out
        assertThat(call(member, put(access), Map.of("restricted", true, "userIds", List.of(), "roleIds", List.of(team)), 200).get("userIds").size()).isZero();
        assertThat(call(member, put(access), Map.of("restricted", true, "userIds", List.of(), "roleIds", List.of(other)), 200).get("userIds").toString()).contains("" + tina);
        // not mentioning roles keeps them; an unknown one is refused
        assertThat(call(admin, put(access), Map.of("restricted", true, "userIds", List.of()), 200).get("roleIds").toString()).contains("" + other);
        text(admin, put(access), Map.of("restricted", true, "userIds", List.of(), "roleIds", List.of(999999)), 422);

        text(member, get(client), null, 404);
        Map<String, Object> move = Map.of("fullName", "Tina Team", "enabled", true, "roleId", other);
        call(admin, put("/api/users/" + tina), move, 200);
        text(member, get(client), null, 200);   // given the role: sees it at once
        call(admin, put("/api/users/" + tina), Map.of("fullName", "Tina Team", "enabled", true, "roleId", team), 200);
        text(member, get(client), null, 404);
        // deleting the last chosen role leaves administrators only
        text(admin, delete("/api/roles/" + other), null, 204);
        text(outsider, get(client), null, 404);
        // opened to everyone: the choice is forgotten
        assertThat(call(admin, put(access), Map.of("restricted", false), 200).get("roleIds").size()).isZero();
    }

    @Test
    @DirtiesContext(methodMode = DirtiesContext.MethodMode.AFTER_METHOD)
    void theDailyJobCoversEveryoneWhoeverStartsIt() throws Exception {
        long priya = employee("EMP-1003");   // leaves in 12 days, at the restricted client
        TestDate.set(clock, LocalDate.now().plusDays(20));
        try {
            silent("dashboard", text(outsider, get("/api/dashboard"), null, 200));   // the first request of the new day runs the job
            assertThat(jdbc.queryForObject("SELECT status FROM employees WHERE id = ?", String.class, priya)).isEqualTo("RESIGNED");
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM po_assignments WHERE employee_id = ? AND active = TRUE", Integer.class, priya)).isZero();
        } finally { TestDate.reset(clock); }
    }
}
