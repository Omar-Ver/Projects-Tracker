package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Who replaced whom: picked when adding someone, or recorded later; the leaver's vacancy closes; the chain shows on both. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-replace-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ReplacementChainIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-replace")) {
            AppUser a = new AppUser("qa-replace", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-replace"))).build();
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        String s = mvc.perform(req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private static int n = 0;   // unique phone numbers across the tests (one database)
    private JsonNode hire(String name, long lineId, Map<String, Object> extra, int expected) throws Exception {
        Map<String, Object> body = new HashMap<>(Map.of("autoGenerateId", true, "fullName", name, "email", name.toLowerCase().replace(' ', '.') + "@replace.test",
                "phone", "+20122000" + String.format("%04d", ++n), "role", "Dev", "hireDate", "2026-03-01", "lineItemId", lineId));
        body.putAll(extra);
        return send(post("/api/employees"), body, expected);
    }

    private List<String> chain(long pk) throws Exception {
        List<String> out = new ArrayList<>();
        for (JsonNode s : fetch("/api/employees/" + pk).get("replacementChain"))
            out.add(s.get("fullName").asText() + (s.get("self").asBoolean() ? "*" : ""));
        return out;
    }

    private String vacancyStatus(long id) throws Exception {
        for (JsonNode v : fetch("/api/vacancies?status=")) if (v.get("id").asLong() == id) return v.get("status").asText();
        return null;
    }

    @Test
    void replacementsCloseTheLeaversVacancyAndShowAsAChainOnEveryone() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-REPL-1", "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2027-12-31", "currency", "EGP",
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 30000, "headcount", 4),
                        Map.of("lineNumber", "2", "description", "QA", "monthlyRate", 20000, "headcount", 2))), 201);
        long line1 = po.get("lineItems").get(0).get("id").asLong(), line2 = po.get("lineItems").get(1).get("id").asLong();

        // Shehab resigns with a replacement: his vacancy opens; Mohamed is added as an extra person and it stays open
        JsonNode shehab = hire("Shehab Leaver", line1, Map.of(), 201);
        long s = shehab.get("id").asLong();
        long vac = send(put("/api/employees/" + s + "/last-working-day"), Map.of("lastWorkingDay", "2027-01-31", "requireReplacement", true), 200)
                .get("vacancyCreated").get("id").asLong();
        JsonNode mohamed = hire("Mohamed Later", line1, Map.of("additionalHeadcount", true), 201);
        long m = mohamed.get("id").asLong();
        assertThat(vacancyStatus(vac)).isEqualTo("OPEN");
        assertThat(chain(m)).isEmpty();

        // he is offered as someone to replace, then recorded: the vacancy closes and both see the link
        JsonNode cands = fetch("/api/employees/replacement-candidates?lineItemId=" + line1 + "&forEmployee=" + m);
        assertThat(cands.toString()).contains("Shehab Leaver").contains("\"openVacancyId\":" + vac);
        send(put("/api/employees/" + m + "/replaces"), Map.of("leaverId", s), 200);
        assertThat(vacancyStatus(vac)).isEqualTo("FILLED");
        assertThat(chain(m)).containsExactly("Shehab Leaver", "Mohamed Later*");
        assertThat(chain(s)).containsExactly("Shehab Leaver*", "Mohamed Later");
        // Shehab can't be replaced twice
        send(put("/api/employees/" + hire("Someone Else", line2, Map.of(), 201).get("id").asLong() + "/replaces"), Map.of("leaverId", s), 409);

        // later Mohamed is replaced from the add form by someone on another line: his last day is recorded and the chain grows
        JsonNode next = hire("Next Person", line2, Map.of("replacesEmployeeId", m, "replacedLastWorkingDay", "2027-06-30"), 201);
        assertThat(fetch("/api/employees/" + m).get("status").asText()).isEqualTo("RESIGNING");
        assertThat(chain(next.get("id").asLong())).containsExactly("Shehab Leaver", "Mohamed Later", "Next Person*");
        assertThat(chain(s)).containsExactly("Shehab Leaver*", "Mohamed Later", "Next Person");

        // a loop is refused; removing a link re-opens the leaver's vacancy
        send(put("/api/employees/" + s + "/replaces"), Map.of("leaverId", next.get("id").asLong()), 422);
        send(put("/api/employees/" + m + "/replaces"), Collections.singletonMap("leaverId", null), 200);
        assertThat(vacancyStatus(vac)).isEqualTo("OPEN");
        assertThat(chain(s)).isEmpty();
        assertThat(chain(m)).containsExactly("Mohamed Later*", "Next Person");
    }

    @Test
    void aVacancysReplacingAndFilledByCanBeSetLaterAndCancellingNeedsAReason() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-REPL-2", "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2027-12-31", "currency", "EGP",
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 30000, "headcount", 4))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();
        long a = hire("Amr Gone", line, Map.of(), 201).get("id").asLong();
        // a position opened by hand, without saying whom it replaces; Basma was hired without filling it
        long vac = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Dev", "lineItemId", line), 201).get("id").asLong();
        long b = hire("Basma Joined", line, Map.of("additionalHeadcount", true), 201).get("id").asLong();

        // set both on the vacancy: it closes and both profiles show the link
        JsonNode v = send(put("/api/vacancies/" + vac + "/links"), Map.of("vacatedByEmployeeId", a, "filledByEmployeeId", b), 200);
        assertThat(v.get("status").asText()).isEqualTo("FILLED");
        assertThat(v.get("vacatedByName").asText()).isEqualTo("Amr Gone");
        assertThat(chain(b)).containsExactly("Amr Gone", "Basma Joined*");
        assertThat(chain(a)).containsExactly("Amr Gone*", "Basma Joined");

        // Basma can't fill a second one; clearing who filled it re-opens it
        long vac2 = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Dev", "lineItemId", line, "allowDuplicate", true), 201).get("id").asLong();
        send(put("/api/vacancies/" + vac2 + "/links"), Map.of("filledByEmployeeId", b), 409);
        send(put("/api/vacancies/" + vac + "/links"), Collections.singletonMap("vacatedByEmployeeId", a), 200);
        assertThat(vacancyStatus(vac)).isEqualTo("OPEN");
        assertThat(chain(b)).isEmpty();

        // cancelling needs a reason, which is kept
        send(post("/api/vacancies/" + vac2 + "/cancel"), Map.of("reason", "  "), 400);
        send(post("/api/vacancies/" + vac2 + "/cancel"), Map.of("reason", "Client reduced the team"), 200);
        JsonNode cancelled = null;
        for (JsonNode x : fetch("/api/vacancies?status=CANCELLED")) if (x.get("id").asLong() == vac2) cancelled = x;
        assertThat(cancelled.get("cancelReason").asText()).isEqualTo("Client reduced the team");
        assertThat(cancelled.get("cancelledBy").asText()).isEqualTo("qa-replace");
        send(put("/api/vacancies/" + vac2 + "/links"), Map.of("vacatedByEmployeeId", a), 422);
    }

    /** A saved custom user with exactly these permissions (they are read from the database on each request). */
    private MockMvc as(String username, Set<Permission> perms) {
        if (!users.existsByUsername(username)) {
            AppUser u = new AppUser(username, "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
            u.setPermissionSet(EnumSet.copyOf(perms));
            u.setMustChangePassword(false);
            users.save(u);
        }
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(username))).build();
    }

    @Test
    void settingAVacancysReplacingAndFilledByNeedsItsOwnPermission() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-REPL-3", "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2027-12-31", "currency", "EGP",
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 30000, "headcount", 4))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();
        long a = hire("Perm Leaver", line, Map.of(), 201).get("id").asLong();
        long vac = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Dev", "lineItemId", line, "allowDuplicate", true), 201).get("id").asLong();
        String body = json.writeValueAsString(Map.of("vacatedByEmployeeId", a));

        // filling positions and editing POs / vacancies is not enough
        as("qa-no-links", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EMPLOYEES_FILL, Permission.PO_EDIT, Permission.PO_LINES, Permission.PO_PRICES, Permission.POSITIONS, Permission.POSITION_PO, Permission.SPOC_DIRECTORY))
                .perform(put("/api/vacancies/" + vac + "/links").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());
        // with "Vacancy replacing / filled by" it works
        as("qa-links", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.VACANCY_LINKS))
                .perform(put("/api/vacancies/" + vac + "/links").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk());
    }
}
