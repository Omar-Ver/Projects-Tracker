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
 * One position, one person: the replacement decision is kept when the last working day moves, a second open vacancy
 * on a PO line needs confirmation, and a new hire on an occupied line says whom they replace (overlap allowed).
 */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-replacement-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ReplacementIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;
    int seq = 0;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-repl")) {
            AppUser a = new AppUser("qa-repl", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-repl").authorities(
                        new SimpleGrantedAuthority("PERM_PO_EDIT"), new SimpleGrantedAuthority("PERM_PO_LINES"), new SimpleGrantedAuthority("PERM_PO_PRICES"), new SimpleGrantedAuthority("PERM_POSITIONS"), new SimpleGrantedAuthority("PERM_POSITION_PO"), new SimpleGrantedAuthority("PERM_SPOC_DIRECTORY"), new SimpleGrantedAuthority("PERM_EMPLOYEES"), new SimpleGrantedAuthority("PERM_PROJECTS")))).build();
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        String s = mvc.perform(req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    /** Onboard someone on a free-slot line; extra = additional fields (replacesEmployeeId, additionalHeadcount, ...). */
    private JsonNode hire(String name, long line, LocalDate hireDate, Map<String, Object> extra, int expected) throws Exception {
        int n = ++seq;
        Map<String, Object> body = new HashMap<>(Map.of("autoGenerateId", true, "fullName", name, "email", "repl" + n + "@example.test",
                "phone", "+20100000" + (5000 + n), "role", "Dev", "hireDate", hireDate.toString(), "lineItemId", line));
        body.put("extra", Map.of("seniority", "Mid"));
        body.putAll(extra);
        return send(post("/api/employees"), body, expected);
    }

    private JsonNode lwd(long pk, LocalDate date, Boolean replace, Boolean allowDup, int expected) throws Exception {
        Map<String, Object> body = new HashMap<>();
        body.put("lastWorkingDay", date.toString());
        body.put("requireReplacement", replace);
        body.put("allowDuplicateVacancy", allowDup);
        return send(put("/api/employees/" + pk + "/last-working-day"), body, expected);
    }

    private JsonNode vacancy(long id) throws Exception {
        for (JsonNode v : fetch("/api/vacancies")) if (v.get("id").asLong() == id) return v;
        throw new AssertionError("vacancy " + id + " not found");
    }

    @Test
    void onePositionOnePerson() throws Exception {
        LocalDate today = clock.today();
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-REPL-1", "projectId", projectId,
                "startDate", today.minusMonths(2).toString(), "endDate", today.plusMonths(10).toString(),
                "lineItems", List.of(
                        Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2),
                        Map.of("lineNumber", "20", "description", "QA", "monthlyRate", 20000, "headcount", 2),
                        Map.of("lineNumber", "30", "description", "BA", "monthlyRate", 25000, "headcount", 1))), 201);
        long line10 = po.get("lineItems").get(0).get("id").asLong();
        long line20 = po.get("lineItems").get(1).get("id").asLong();
        long line30 = po.get("lineItems").get(2).get("id").asLong();

        // an empty line: no question asked
        long a = hire("Ahmed First", line10, today.minusMonths(1), Map.of(), 201).get("id").asLong();

        // someone already on the line: "is this a replacement?" must be answered
        JsonNode asked = hire("Basma Second", line10, today.minusDays(5), Map.of(), 409);
        assertThat(asked.get("fieldErrors").get("lineOccupied").asText()).contains("Ahmed First").contains("line 10");
        long b = hire("Basma Second", line10, today.minusDays(5), Map.of("additionalHeadcount", true), 201).get("id").asLong();

        // A resigns with a replacement -> vacancy on line 10
        JsonNode first = lwd(a, today.plusDays(30), true, null, 200);
        long v1 = first.get("vacancyCreated").get("id").asLong();
        assertThat(vacancy(v1).get("availableFrom").asText()).isEqualTo(today.plusDays(31).toString());

        // the last working day moves: the first decision is kept even if "No" is sent, the vacancy follows the date
        JsonNode moved = lwd(a, today.plusDays(45), false, null, 200);
        assertThat(moved.get("vacancyCreated").isNull()).isTrue();
        assertThat(moved.get("messages").toString()).contains("Replacement decision kept");
        assertThat(moved.get("employee").get("replacementRequested").asBoolean()).isTrue();
        assertThat(vacancy(v1).get("status").asText()).isEqualTo("OPEN");
        assertThat(vacancy(v1).get("availableFrom").asText()).isEqualTo(today.plusDays(46).toString());

        // B resigns too: line 10 already has open vacancy #v1 -> confirm before a second one
        JsonNode dup = lwd(b, today.plusDays(20), true, null, 409);
        assertThat(dup.get("fieldErrors").get("duplicateVacancy").asText()).contains(String.format("POS-%04d", v1)).contains("Ahmed First");
        assertThat(fetch("/api/employees/" + b).get("status").asText()).isEqualTo("HIRED");   // nothing saved
        long v2 = lwd(b, today.plusDays(20), true, true, 200).get("vacancyCreated").get("id").asLong();
        assertThat(v2).isNotEqualTo(v1);

        // occupancy: both people with their open vacancies
        JsonNode occ = fetch("/api/po-lines/" + line10 + "/occupancy");
        assertThat(occ.get("people").size()).isEqualTo(2);
        assertThat(occ.get("openVacancies").size()).isEqualTo(2);
        assertThat(occ.get("freeSlots").asLong()).isZero();

        // C replaces A on the full line, joining BEFORE A's last day (overlap allowed): fills A's vacancy
        JsonNode c = hire("Cairo Third", line10, today.plusDays(10), Map.of("replacesEmployeeId", a), 201);
        assertThat(c.get("currentAssignment").get("lineItemId").asLong()).isEqualTo(line10);
        assertThat(vacancy(v1).get("status").asText()).isEqualTo("FILLED");
        assertThat(vacancy(v1).get("filledByEmployeeId").asText()).isEqualTo(c.get("employeeId").asText());

        // A can't be replaced twice
        JsonNode twice = hire("Dina Fourth", line10, today.plusDays(12), Map.of("replacesEmployeeId", a), 409);
        assertThat(twice.get("fieldErrors").get("replacesEmployeeId").asText()).contains("already replaced");
        // and moving A's date again opens nothing new
        assertThat(lwd(a, today.plusDays(50), true, null, 200).get("vacancyCreated").isNull()).isTrue();
        assertThat(fetch("/api/po-lines/" + line10 + "/occupancy").get("openVacancies").size()).isEqualTo(1);   // only B's

        // E works on line 30 (no last day yet); F replaces E -> E's last working day is required, then recorded
        long e = hire("Eman Fifth", line30, today.minusMonths(1), Map.of(), 201).get("id").asLong();
        JsonNode noDay = hire("Farid Sixth", line30, today.plusDays(14), Map.of("replacesEmployeeId", e), 422);
        assertThat(noDay.get("fieldErrors").has("replacedLastWorkingDay")).isTrue();
        JsonNode f = hire("Farid Sixth", line30, today.plusDays(14), Map.of("replacesEmployeeId", e,
                "replacedLastWorkingDay", today.plusDays(20).toString()), 201);
        JsonNode eNow = fetch("/api/employees/" + e);
        assertThat(eNow.get("status").asText()).isEqualTo("RESIGNING");
        assertThat(eNow.get("lastWorkingDay").asText()).isEqualTo(today.plusDays(20).toString());
        assertThat(eNow.get("replacementRequested").asBoolean()).isTrue();
        assertThat(eNow.get("vacanciesCreated").get(0).get("filledByEmployeeId").asText()).isEqualTo(f.get("employeeId").asText());
        // someone already replaced (E by Farid) can't be replaced again, from any line
        assertThat(hire("Gamal Seventh", line20, today, Map.of("replacesEmployeeId", e), 409).get("fieldErrors").get("replacesEmployeeId").asText()).contains("Farid Sixth");

        // a position opened by hand on a line that already has an open one asks first
        send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "QA", "lineItemId", line20), 201);
        JsonNode again = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "QA", "lineItemId", line20), 409);
        assertThat(again.get("fieldErrors").has("duplicateVacancy")).isTrue();
        send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "QA", "lineItemId", line20, "allowDuplicate", true), 201);
    }
}
