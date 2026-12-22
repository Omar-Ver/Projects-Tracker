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

/**
 * Removing a resignation date puts the person back to Hired (and back on their PO line if they had already left);
 * a candidate's profile can open - or open and take - the exact position of someone who left without a vacancy.
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-undo-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ResignationUndoAndReplacementPositionIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-undo")) {
            AppUser a = new AppUser("qa-undo", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-undo").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
    }

    private JsonNode call(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private long line(String poNumber, LocalDate t) throws Exception {
        long projectId = call(get("/api/projects"), null, 200).get(0).get("id").asLong();
        return call(post("/api/purchase-orders"), Map.of("poNumber", poNumber, "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(8).withDayOfMonth(1).toString(), "endDate", t.plusMonths(6).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 3))), 201)
                .get("lineItems").get(0).get("id").asLong();
    }

    private long hire(String name, String email, String phone, LocalDate hired, Long line) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("autoGenerateId", true, "fullName", name, "email", email, "phone", phone,
                "role", "Backend Developer", "hireDate", hired.toString()));
        body.put("extra", Map.of("seniority", "Mid"));
        if (line != null) { body.put("lineItemId", line); body.put("additionalHeadcount", true); }
        return call(post("/api/employees"), body, 201).get("id").asLong();
    }

    private long onboardWithoutPo(String name, String email, String phone, LocalDate start) throws Exception {
        long projectId = call(get("/api/projects"), null, 200).get(0).get("id").asLong();
        long vacancy = call(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Backend Developer", "seniority", "Mid", "monthlyRate", 30000), 201).get("id").asLong();
        return call(post("/api/employees"), new HashMap<>(Map.of("autoGenerateId", true, "fullName", name, "email", email, "phone", phone,
                "role", "Backend Developer", "hireDate", start.toString(), "vacancyId", vacancy)), 201).get("id").asLong();
    }

    /** The Edit window's save, with the resignation date set or cleared. */
    private JsonNode saveResignationDate(long id, LocalDate date) throws Exception {
        JsonNode e = call(get("/api/employees/" + id), null, 200);
        Map<String, Object> extra = new HashMap<>();
        extra.put("resignedOn", date == null ? null : date.toString());
        extra.put("resignationReason", date == null ? "" : "Moving abroad");
        extra.put("contractEndDate", e.get("contractEndDate").isNull() ? null : e.get("contractEndDate").asText());
        Map<String, Object> body = new HashMap<>(Map.of("fullName", e.get("fullName").asText(), "role", e.get("role").asText(),
                "hireDate", e.get("hireDate").asText(), "email", e.get("email").asText(), "phone", e.get("phone").asText()));
        body.put("extra", extra);
        return call(put("/api/employees/" + id), body, 200);
    }

    @Test
    void clearingTheResignationDateMakesThemAWorkingEmployeeAgain() throws Exception {
        LocalDate t = clock.today();
        long line = line("PO-UNDO-1", t);
        long id = hire("Omar Staying", "undo1@example.test", "+201220001111", t.minusMonths(6), line);

        // leaving next month, then not after all
        JsonNode leaving = saveResignationDate(id, t.plusDays(20));
        assertThat(leaving.get("status").asText()).isIn("RESIGNING", "LEAVING");
        JsonNode back = saveResignationDate(id, null);
        assertThat(back.get("status").asText()).isEqualTo("HIRED");
        assertThat(back.get("lastWorkingDay").isNull()).isTrue();
        assertThat(back.get("resignedOn").isNull()).isTrue();
        assertThat(back.get("resignationReason").isNull()).isTrue();
        assertThat(back.get("currentAssignment").get("lineItemId").asLong()).isEqualTo(line);

        // already gone (date passed, off the PO line), then the resignation is removed: back on the same line, billed again
        JsonNode gone = saveResignationDate(id, t.minusDays(3));
        assertThat(gone.get("status").asText()).isEqualTo("RESIGNED");
        assertThat(gone.get("currentAssignment").isNull()).isTrue();
        JsonNode restored = saveResignationDate(id, null);
        assertThat(restored.get("status").asText()).isEqualTo("HIRED");
        assertThat(restored.get("lastWorkingDay").isNull()).isTrue();
        assertThat(restored.get("currentAssignment").get("lineItemId").asLong()).isEqualTo(line);
        assertThat(restored.get("contractEndDate").asText()).isGreaterThan(t.toString());

        YearMonth now = YearMonth.from(t);
        java.math.BigDecimal billed = java.math.BigDecimal.ZERO;
        for (JsonNode l : call(get("/api/invoices/preview").param("year", "" + now.getYear()).param("month", "" + now.getMonthValue()), null, 200).get("lines"))
            if ("Omar Staying".equals(l.get("employeeName").asText())) billed = billed.add(l.get("amount").decimalValue());
        assertThat(billed).isEqualByComparingTo("30000");

        // the daily job leaves them working; the Resignation panel's last working day can be undone the same way
        call(post("/api/system/lifecycle/run"), null, 200);
        assertThat(call(get("/api/employees/" + id), null, 200).get("status").asText()).isEqualTo("HIRED");
        call(put("/api/employees/" + id + "/last-working-day"), Map.of("lastWorkingDay", t.minusDays(1).toString(), "requireReplacement", true), 200);
        JsonNode undone = call(put("/api/employees/" + id + "/withdraw-resignation"), null, 200);
        assertThat(undone.get("employee").get("status").asText()).isEqualTo("HIRED");
        assertThat(undone.get("employee").get("currentAssignment").get("lineItemId").asLong()).isEqualTo(line);
        // the replacement vacancy opened for them is gone
        for (JsonNode v : call(get("/api/vacancies"), null, 200))
            if (v.get("vacatedByName").asText("").equals("Omar Staying")) assertThat(v.get("status").asText()).isNotIn("OPEN", "ON_HOLD");
    }

    @Test
    void aCandidateCanReserveOrTakeTheExactPositionOfSomeoneWhoLeft() throws Exception {
        LocalDate t = clock.today();
        long line = line("PO-REPL-1", t);
        long leaver = hire("Lina Leaving", "repl1@example.test", "+201220002221", t.minusMonths(5), line);
        call(put("/api/employees/" + leaver + "/last-working-day"), Map.of("lastWorkingDay", t.minusDays(2).toString(), "requireReplacement", false), 200);
        // two candidates onboarded before a PO arrived (each on a position without a PO)
        long candidate = onboardWithoutPo("Karim Candidate", "repl2@example.test", "+201220002222", t);
        long other = onboardWithoutPo("Other Candidate", "repl3@example.test", "+201220002223", t);

        // someone still working can't be "replaced" this way
        long working = hire("Still Working", "repl4@example.test", "+201220002224", t.minusMonths(2), line);
        call(post("/api/employees/" + candidate + "/replacement-position"), Map.of("leaverId", working, "mode", "RESERVE"), 422);

        // reserve: the leaver's exact position opens, requested for this candidate
        JsonNode r = call(post("/api/employees/" + candidate + "/replacement-position"), Map.of("leaverId", leaver, "mode", "RESERVE"), 200);
        JsonNode v = r.get("vacancyCreated");
        assertThat(v.get("status").asText()).isEqualTo("OPEN");
        assertThat(v.get("lineItemId").asLong()).isEqualTo(line);
        assertThat(v.get("monthlyRate").decimalValue()).isEqualByComparingTo("30000");
        assertThat(v.get("role").asText()).isEqualTo("Backend Developer");
        assertThat(v.get("vacatedByName").asText()).isEqualTo("Lina Leaving");
        assertThat(v.get("requestedForName").asText()).isEqualTo("Karim Candidate");
        // nobody else can take it through this request
        call(post("/api/employees/" + other + "/replacement-position"), Map.of("leaverId", leaver, "mode", "RESERVE"), 409);

        // place now: on the line from the start date, recorded as the replacement
        JsonNode placed = call(post("/api/employees/" + candidate + "/replacement-position"),
                Map.of("leaverId", leaver, "mode", "PLACE", "startDate", t.toString()), 200);
        JsonNode emp = placed.get("employee");
        assertThat(emp.get("currentAssignment").get("lineItemId").asLong()).isEqualTo(line);
        assertThat(emp.get("currentAssignment").get("startDate").asText()).isEqualTo(t.toString());
        assertThat(placed.get("vacancyCreated").get("id").asLong()).isEqualTo(v.get("id").asLong());   // the same position, not a second one
        assertThat(placed.get("vacancyCreated").get("status").asText()).isEqualTo("FILLED");
        assertThat(emp.get("replacementChain").toString()).contains("Lina Leaving");
        assertThat(placed.get("messages").toString()).contains("without a PO");   // their placeholder position is closed

        // already replaced now
        call(post("/api/employees/" + other + "/replacement-position"), Map.of("leaverId", leaver, "mode", "PLACE", "startDate", t.toString()), 409);
    }

    @Test
    void requestReplacementOpensAVacancyOnTheirLineOrANewOne() throws Exception {
        LocalDate t = clock.today();
        long line = line("PO-REQREP-1", t);
        long newLine = line("PO-REQREP-2", t);
        long a = hire("Rana Resigned", "reqrep1@example.test", "+201220004441", t.minusMonths(4), line);
        long b = hire("Sami Moved", "reqrep2@example.test", "+201220004442", t.minusMonths(4), line);
        long still = hire("Still Here", "reqrep3@example.test", "+201220004443", t.minusMonths(4), line);
        // left without a replacement
        call(put("/api/employees/" + a + "/last-working-day"), Map.of("lastWorkingDay", t.minusDays(3).toString(), "requireReplacement", false), 200);
        call(put("/api/employees/" + b + "/last-working-day"), Map.of("lastWorkingDay", t.plusDays(10).toString(), "requireReplacement", false), 200);
        call(post("/api/system/lifecycle/run"), null, 200);

        // someone still working: not yet
        call(post("/api/employees/" + still + "/replacement-vacancy"), Map.of(), 422);

        // same PO line and project
        JsonNode r = call(post("/api/employees/" + a + "/replacement-vacancy"), Map.of(), 200);
        JsonNode v = r.get("vacancyCreated");
        assertThat(v.get("lineItemId").asLong()).isEqualTo(line);
        assertThat(v.get("vacatedByName").asText()).isEqualTo("Rana Resigned");
        assertThat(v.get("role").asText()).isEqualTo("Backend Developer");
        assertThat(v.get("availableFrom").asText()).isEqualTo(t.minusDays(2).toString());
        assertThat(v.get("status").asText()).isEqualTo("OPEN");
        // only once
        call(post("/api/employees/" + a + "/replacement-vacancy"), Map.of(), 409);
        // filling it (onboarding into the vacancy) shows the replacement on the leaver's profile, with links to both
        long filler = call(post("/api/employees"), new HashMap<>(Map.of("autoGenerateId", true, "fullName", "Fady Filler", "email", "reqrep4@example.test",
                "phone", "+201220004444", "role", "Backend Developer", "hireDate", t.toString(), "vacancyId", v.get("id").asLong())), 201).get("id").asLong();
        JsonNode chain = call(get("/api/employees/" + a), null, 200).get("replacementChain");
        assertThat(chain.size()).isEqualTo(2);
        assertThat(chain.get(0).get("self").asBoolean()).isTrue();
        assertThat(chain.get(1).get("employeePk").asLong()).isEqualTo(filler);
        JsonNode filledV = call(get("/api/employees/" + a), null, 200).get("vacanciesCreated").get(0);
        assertThat(filledV.get("filledById").asLong()).isEqualTo(filler);
        assertThat(filledV.get("vacatedById").asLong()).isEqualTo(a);

        // the PO changed: the new PO's line
        JsonNode r2 = call(post("/api/employees/" + b + "/replacement-vacancy"), Map.of("lineItemId", newLine), 200);
        assertThat(r2.get("vacancyCreated").get("lineItemId").asLong()).isEqualTo(newLine);
        assertThat(r2.get("vacancyCreated").get("poNumber").asText()).isEqualTo("PO-REQREP-2");
        assertThat(r2.get("vacancyCreated").get("availableFrom").asText()).isEqualTo(t.plusDays(11).toString());
    }

    @Test
    void aCandidateCanGetABrandNewPositionWhenTheOldOneWasClosed() throws Exception {
        LocalDate t = clock.today();
        long line = line("PO-NEWPOS-1", t);
        long projectId = call(get("/api/projects"), null, 200).get(0).get("id").asLong();
        long candidate = onboardWithoutPo("Nour Newposition", "newpos1@example.test", "+201220003331", t);

        // reserve without a PO yet: a new vacancy, reserved for them, noting who it replaces
        JsonNode r = call(post("/api/employees/" + candidate + "/replacement-position"), Map.of("mode", "RESERVE", "projectId", projectId,
                "role", "Data Engineer", "replacing", "Hany Gone (left 2025)"), 200);
        JsonNode v = r.get("vacancyCreated");
        assertThat(v.get("status").asText()).isEqualTo("OPEN");
        assertThat(v.get("role").asText()).isEqualTo("Data Engineer");
        assertThat(v.get("poMissing").asBoolean()).isTrue();
        assertThat(v.get("requestedForName").asText()).isEqualTo("Nour Newposition");
        assertThat(v.get("notes").asText()).contains("replacing Hany Gone");
        // placing on it needs a PO line first
        call(post("/api/employees/" + candidate + "/replacement-position"), Map.of("mode", "PLACE", "vacancyId", v.get("id").asLong(), "startDate", t.toString()), 422);
        // title and project are required for a new one
        call(post("/api/employees/" + candidate + "/replacement-position"), Map.of("mode", "RESERVE", "projectId", projectId), 422);

        // a new position on a PO line, placed straight away
        JsonNode placed = call(post("/api/employees/" + candidate + "/replacement-position"), Map.of("mode", "PLACE", "projectId", projectId,
                "role", "Data Engineer", "lineItemId", line, "replacing", "Hany Gone", "startDate", t.toString()), 200);
        assertThat(placed.get("employee").get("currentAssignment").get("lineItemId").asLong()).isEqualTo(line);
        assertThat(placed.get("vacancyCreated").get("status").asText()).isEqualTo("FILLED");
        assertThat(placed.get("vacancyCreated").get("monthlyRate").decimalValue()).isEqualByComparingTo("30000");
    }
}
