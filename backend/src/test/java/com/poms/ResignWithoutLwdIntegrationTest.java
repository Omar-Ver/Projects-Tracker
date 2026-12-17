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

/** The Resign button: resigned before the last working day is known, and who is reminded. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-resign-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ResignWithoutLwdIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc mvc;

    /** Everyday PO / employee / invoice work, without the two new permissions. */
    static final List<String> BASE = List.of("PERM_PO_EDIT", "PERM_PO_LINES", "PERM_PO_PRICES", "PERM_POSITIONS", "PERM_POSITION_PO", "PERM_SPOC_DIRECTORY", "PERM_PROJECTS", "PERM_EMPLOYEES_ADD", "PERM_EDIT_NAME_ID", "PERM_EDIT_CONTACTS", "PERM_EDIT_HR", "PERM_EDIT_SKILLS", "PERM_EDIT_SALARY", "PERM_EDIT_BUDGET", "PERM_BULK_EDIT", "PERM_EMPLOYEE_FILES", "PERM_PAST_PO_WORK", "PERM_REWARDS_EDIT",
            "PERM_EMPLOYEES_MOVE", "PERM_INVOICES", "PERM_DELETE", "PERM_SEE_INVOICES", "PERM_SEE_POS", "PERM_SEE_EMPLOYEES", "PERM_SEE_PROJECTS", "PERM_SEE_DASHBOARD", "PERM_COST_SPLIT");

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-resign")) {
            AppUser a = new AppUser("qa-resign", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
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
        String name = "qa-rsg-" + Integer.toHexString(set.toString().hashCode());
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

    private JsonNode fetchAs(RequestPostProcessor who, String url) throws Exception {
        return json.readTree(mvc.perform(get(url).with(who)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private boolean listed(JsonNode actions, long pk) {
        for (JsonNode n : actions.get("missingLwd")) if (n.get("employeePk").asLong() == pk) return true;
        return false;
    }

    @Test
    void resignWithoutLastWorkingDayRemindsOnlyThoseNotified() throws Exception {
        YearMonth now = YearMonth.now(), prev = now.minusMonths(1);
        JsonNode po = newPo("PO-RSG-1", prev, now.plusMonths(6));
        long line1 = po.get("lineItems").get(0).get("id").asLong();
        JsonNode emp = send(post("/api/employees"), as(), Map.of("autoGenerateId", true, "fullName", "Leaving Soon",
                "email", "leaving.soon@example.test", "phone", "+201000000401", "role", "Developer",
                "hireDate", prev.atDay(1).toString(), "lineItemId", line1), 201);
        long pk = emp.get("id").asLong();

        // the button needs its own permission (setting the LWD is not enough), and the replacement question is required
        Map<String, Object> yes = Map.of("reason", "Moving abroad", "requireReplacement", true);
        String usage = "/api/purchase-orders/" + po.get("id").asLong() + "/consumption";
        BigDecimal plannedBefore = fetch(usage).get("lines").get(0).get("planned").decimalValue();
        send(put("/api/employees/" + pk + "/resign"), as("PERM_EMPLOYEES_RESIGN"), yes, 403);
        send(put("/api/employees/" + pk + "/resign"), only("PERM_MARK_RESIGNED", "PERM_SEE_EMPLOYEES"), Map.of("reason", "x"), 400);
        JsonNode resigned = send(put("/api/employees/" + pk + "/resign"), only("PERM_MARK_RESIGNED", "PERM_SEE_EMPLOYEES"), yes, 200).get("employee");
        assertThat(resigned.get("status").asText()).isEqualTo("RESIGNING");
        assertThat(resigned.get("lastWorkingDay").isNull()).isTrue();
        assertThat(resigned.get("resignationReason").asText()).isEqualTo("Moving abroad");
        // a replacement vacancy is opened on their line, with no date until the last working day is known
        JsonNode vac = fetch("/api/employees/" + pk).get("vacanciesCreated");
        assertThat(vac.size()).isEqualTo(1);
        assertThat(vac.get(0).get("status").asText()).isEqualTo("OPEN");
        assertThat(vac.get(0).get("availableFrom").isNull()).isTrue();
        // the leaver is still billed and the dateless vacancy plans nothing on top of them
        assertThat(fetch(usage).get("lines").get(0).get("planned").decimalValue()).isEqualByComparingTo(plannedBefore);
        fetch("/api/dashboard");
        // twice: refused
        send(put("/api/employees/" + pk + "/resign"), only("PERM_MARK_RESIGNED", "PERM_SEE_EMPLOYEES"), Map.of("requireReplacement", false), 422);

        // still billed on the line while the date is missing
        assertThat(lines(now, "PO-RSG-1").stream().anyMatch(l -> l.get("employeeId").asText().equals(emp.get("employeeId").asText()))).isTrue();
        // reports count them as resigning (not just working) even without the date
        Map<String, Object> report = new HashMap<>(Map.of("dataset", "projects", "groupBy", "person", "layout", "table",
                "from", prev.atDay(1).toString(), "to", java.time.LocalDate.now().toString()));
        report.put("columns", java.util.List.of("employeeName", "personStatus", "resigning", "working"));
        JsonNode row = null;
        for (JsonNode r : send(post("/api/reports/run"), as("PERM_SEE_REPORTS"), report, 200).get("rows"))
            if ("Leaving Soon".equals(r.path("employeeName").asText())) row = r;
        assertThat(row).isNotNull();
        assertThat(row.get("personStatus").asText()).isEqualTo("Resigning");
        assertThat(row.get("resigning").asInt()).isEqualTo(1);

        // reminded: only people with the notification (and administrators)
        assertThat(listed(fetchAs(only("PERM_SEE_EMPLOYEES", "PERM_NOTIFY_MISSING_LWD"), "/api/actions"), pk)).isTrue();
        assertThat(listed(fetchAs(only("PERM_SEE_EMPLOYEES", "PERM_NOTIFY_TEMP_IDS"), "/api/actions"), pk)).isFalse();
        assertThat(listed(fetchAs(only("PERM_NOTIFY_MISSING_LWD"), "/api/actions"), pk)).isFalse(); // can't see candidates

        // the date is set: no longer reminded; the replacement asked for at Resign is kept and now has its date
        java.time.LocalDate lwd = now.plusMonths(1).atDay(10);
        JsonNode set = send(put("/api/employees/" + pk + "/last-working-day"), as("PERM_EMPLOYEES_RESIGN"),
                Map.of("lastWorkingDay", lwd.toString()), 200);
        assertThat(set.get("employee").get("status").asText()).isEqualTo("RESIGNING");
        assertThat(set.get("employee").get("replacementRequested").asBoolean()).isTrue();
        vac = fetch("/api/employees/" + pk).get("vacanciesCreated");
        assertThat(vac.size()).isEqualTo(1);
        assertThat(vac.get(0).get("availableFrom").asText()).isEqualTo(lwd.plusDays(1).toString());
        assertThat(listed(fetchAs(only("PERM_SEE_EMPLOYEES", "PERM_NOTIFY_MISSING_LWD"), "/api/actions"), pk)).isFalse();

        // undo: someone resigned without a date goes back to Hired and the vacancy opened for them disappears
        JsonNode emp2 = send(post("/api/employees"), as(), Map.of("autoGenerateId", true, "fullName", "Stays After All",
                "email", "stays@example.test", "phone", "+201000000402", "role", "Tester",
                "hireDate", prev.atDay(1).toString(), "lineItemId", po.get("lineItems").get(1).get("id").asLong()), 201);
        long pk2 = emp2.get("id").asLong();
        send(put("/api/employees/" + pk2 + "/resign"), as("PERM_MARK_RESIGNED"), Map.of("requireReplacement", true), 200);
        assertThat(fetch("/api/employees/" + pk2).get("vacanciesCreated").size()).isEqualTo(1);
        JsonNode back = send(put("/api/employees/" + pk2 + "/last-working-day"), as("PERM_EMPLOYEES_RESIGN"), new HashMap<String, Object>(), 200);
        assertThat(back.get("employee").get("status").asText()).isEqualTo("HIRED");
        assertThat(fetch("/api/employees/" + pk2).get("vacanciesCreated").size()).isEqualTo(0);
    }

    @Autowired com.poms.repository.EmployeeRepository employeeRepo;
    @Autowired com.poms.repository.LwdReminderRepository reminderRepo;

    private boolean due(RequestPostProcessor who, long pk) throws Exception {
        for (JsonNode n : fetchAs(who, "/api/actions/lwd-reminders")) if (n.get("employeePk").asLong() == pk) return true;
        return false;
    }

    private com.poms.domain.LwdReminder reminderFor(long pk) {
        return reminderRepo.findAll().stream().filter(x -> x.getEmployeeId() == pk).findFirst().orElseThrow();
    }

    @Test
    void popUpStartsTheMonthAfterThenWeekly() throws Exception {
        YearMonth now = YearMonth.now(), prev = now.minusMonths(1);
        java.time.LocalDate today = java.time.LocalDate.now();
        JsonNode po = newPo("PO-RSG-2", prev, now.plusMonths(6));
        JsonNode emp = send(post("/api/employees"), as(), Map.of("autoGenerateId", true, "fullName", "Forgot The Date",
                "email", "forgot@example.test", "phone", "+201000000403", "role", "Developer",
                "hireDate", prev.atDay(1).toString(), "lineItemId", po.get("lineItems").get(0).get("id").asLong()), 201);
        long pk = emp.get("id").asLong();
        send(put("/api/employees/" + pk + "/resign"), as("PERM_MARK_RESIGNED"), Map.of("requireReplacement", false), 200);
        assertThat(fetch("/api/employees/" + pk).get("vacanciesCreated").size()).isEqualTo(0);

        RequestPostProcessor responsible = only("PERM_SEE_EMPLOYEES", "PERM_NOTIFY_MISSING_LWD");
        RequestPostProcessor other = only("PERM_SEE_EMPLOYEES");
        // resigned this month: the first pop-up is at the start of next month
        assertThat(due(responsible, pk)).isFalse();
        // recorded last month: due now, for the responsible user only
        com.poms.domain.Employee e = employeeRepo.findById(pk).orElseThrow();
        e.setResignationRecordedOn(prev.atDay(20));
        employeeRepo.save(e);
        assertThat(due(responsible, pk)).isTrue();
        assertThat(due(other, pk)).isFalse();
        send(post("/api/actions/lwd-reminders/snooze"), other, Map.of("employeeIds", List.of(pk)), 403);

        // closed / "next week": hidden for a week, then back
        send(post("/api/actions/lwd-reminders/snooze"), responsible, Map.of("employeeIds", List.of(pk)), 204);
        assertThat(due(responsible, pk)).isFalse();
        com.poms.domain.LwdReminder r = reminderFor(pk);
        assertThat(r.getRemindOn()).isEqualTo(today.plusDays(7));
        r.setRemindOn(today);
        reminderRepo.save(r);
        assertThat(due(responsible, pk)).isTrue();
        // "remind me on" a date: must be after today
        send(post("/api/actions/lwd-reminders/snooze"), responsible, Map.of("employeeIds", List.of(pk), "remindOn", today.toString()), 422);
        send(post("/api/actions/lwd-reminders/snooze"), responsible, Map.of("employeeIds", List.of(pk), "remindOn", today.plusDays(3).toString()), 204);
        assertThat(due(responsible, pk)).isFalse();

        // the date is set: never asked again
        send(put("/api/employees/" + pk + "/last-working-day"), as("PERM_EMPLOYEES_RESIGN"), Map.of("lastWorkingDay", now.plusMonths(1).atDay(5).toString()), 200);
        r = reminderFor(pk);
        r.setRemindOn(today);
        reminderRepo.save(r);
        assertThat(due(responsible, pk)).isFalse();
    }
}
