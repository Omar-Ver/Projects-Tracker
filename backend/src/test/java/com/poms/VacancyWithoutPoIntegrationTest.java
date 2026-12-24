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

/** A position opened on a project before its PO arrives: "PO missing", listed for action, then put on a PO line. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-nopo-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class VacancyWithoutPoIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-nopo")) {
            AppUser a = new AppUser("qa-nopo", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-nopo").authorities(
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

    private boolean listedAsNoPo(long vacancyId) throws Exception {
        for (JsonNode n : fetch("/api/actions").get("noPo")) if (n.get("vacancyId").asLong() == vacancyId) return true;
        return false;
    }

    private boolean hireOption(long vacancyId) throws Exception {
        for (JsonNode o : fetch("/api/allocation-options")) if (o.has("vacancyId") && o.get("vacancyId").asLong() == vacancyId) return true;
        return false;
    }

    @Test
    void openWithoutPoThenAssignThePoLater() throws Exception {
        LocalDate today = clock.today();
        JsonNode project = send(post("/api/projects"), Map.of("name", "No-PO Project", "clientName", "Client"), 201);
        long projectId = project.get("id").asLong();

        // opened without a PO: kept on the project, marked PO missing, listed for action, not offered to hires
        Map<String, Object> req = new HashMap<>(Map.of("projectId", projectId, "role", "QA Engineer", "notes", "Client asked to start sourcing"));
        req.put("availableFrom", today.plusDays(7).toString());
        JsonNode v = send(post("/api/vacancies"), req, 201);
        long vid = v.get("id").asLong();
        assertThat(v.get("poMissing").asBoolean()).isTrue();
        assertThat(v.get("poNumber").isNull()).isTrue();
        assertThat(v.get("projectName").asText()).isEqualTo("No-PO Project");
        assertThat(listedAsNoPo(vid)).isTrue();
        assertThat(hireOption(vid)).isFalse();
        boolean inList = false;
        for (JsonNode x : fetch("/api/vacancies?status=OPEN")) if (x.get("id").asLong() == vid) inList = x.get("poMissing").asBoolean();
        assertThat(inList).isTrue();

        // hiring onto it before the PO arrives needs "Onboard without a PO" (see TeamsSpocAndHireWithoutPoIntegrationTest)

        // dashboard, PO list and actions still load with a PO-less position around
        fetch("/api/dashboard");
        fetch("/api/purchase-orders");

        // the PO arrives: one free slot on line 1
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-NOPO-1", "projectId", projectId,
                "startDate", today.minusDays(1).toString(), "endDate", today.plusMonths(12).toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "QA", "monthlyRate", 25000, "headcount", 1),
                        Map.of("lineNumber", "2", "description", "Senior QA", "monthlyRate", 30000, "headcount", 1))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();
        long line2 = po.get("lineItems").get(1).get("id").asLong();

        JsonNode placed = send(put("/api/vacancies/" + vid + "/po"), Map.of("lineItemId", line), 200);
        assertThat(placed.get("poMissing").asBoolean()).isFalse();
        assertThat(placed.get("poNumber").asText()).isEqualTo("PO-NOPO-1");
        assertThat(placed.get("monthlyRate").decimalValue()).isEqualByComparingTo("25000"); // the line's rate
        assertThat(listedAsNoPo(vid)).isFalse();
        assertThat(hireOption(vid)).isTrue();

        // it takes the line's only slot, and can't be placed twice
        send(put("/api/vacancies/" + vid + "/po"), Map.of("lineItemId", line), 422);
        JsonNode another = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Second QA", "lineItemId", line), 422);
        assertThat(another.toString()).contains("No free slot");

        // a position opened directly on a PO line with a free slot
        JsonNode onPo = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Second QA", "lineItemId", line2, "monthlyRate", 26000), 201);
        assertThat(onPo.get("poMissing").asBoolean()).isFalse();
        assertThat(onPo.get("monthlyRate").decimalValue()).isEqualByComparingTo("26000");

        // cancelling a PO-less position works too
        JsonNode third = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Third QA"), 201);
        send(post("/api/vacancies/" + third.get("id").asLong() + "/cancel"), Map.of(), 400);   // a reason is required
        assertThat(send(post("/api/vacancies/" + third.get("id").asLong() + "/cancel"), Map.of("reason", "Client paused the hire"), 200)
                .get("cancelReason").asText()).isEqualTo("Client paused the hire");
        assertThat(listedAsNoPo(third.get("id").asLong())).isFalse();
    }

    /** On hold keeps the slot but stops hiring; the days open and the days held are counted apart. */
    @Test
    void holdAndResumeCountTheDays() throws Exception {
        LocalDate start = clock.today();
        JsonNode project = send(post("/api/projects"), Map.of("name", "Hold Project", "clientName", "Client"), 201);
        long projectId = project.get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-HOLD-1", "projectId", projectId,
                "startDate", start.minusDays(1).toString(), "endDate", start.plusMonths(12).toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 20000, "headcount", 1))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();
        long vid = send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Developer", "lineItemId", line), 201).get("id").asLong();
        String base = "/api/vacancies/" + vid;
        try {
            send(post(base + "/resume"), Map.of(), 422);                       // not on hold yet
            TestDate.set(clock, start.plusDays(10));
            JsonNode held = send(post(base + "/hold"), Map.of("reason", "Client paused hiring"), 200);
            assertThat(held.get("status").asText()).isEqualTo("ON_HOLD");
            assertThat(held.get("holdReason").asText()).isEqualTo("Client paused hiring");
            assertThat(held.get("daysOpen").asInt()).isEqualTo(10);
            send(post(base + "/hold"), Map.of(), 422);                         // already on hold

            // held: still takes the slot, can't be hired into, not offered to hires
            assertThat(send(post("/api/vacancies"), Map.of("projectId", projectId, "role", "Other", "lineItemId", line), 422).toString()).contains("No free slot");
            assertThat(hireOption(vid)).isFalse();
            send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Held Hire", "email", "held.hire@example.test",
                    "phone", "+201000000601", "role", "Dev", "hireDate", start.plusDays(10).toString(), "vacancyId", vid), 422);

            TestDate.set(clock, start.plusDays(16));
            JsonNode listed = null;
            for (JsonNode x : fetch("/api/vacancies?status=ON_HOLD")) if (x.get("id").asLong() == vid) listed = x;
            assertThat(listed).isNotNull();
            assertThat(listed.get("daysOpen").asInt()).isEqualTo(10);           // the open count stops while held
            assertThat(listed.get("daysOnHold").asInt()).isEqualTo(6);

            JsonNode resumed = send(post(base + "/resume"), Map.of(), 200);
            assertThat(resumed.get("status").asText()).isEqualTo("OPEN");
            assertThat(resumed.get("daysOnHold").asInt()).isEqualTo(6);
            assertThat(hireOption(vid)).isTrue();

            TestDate.set(clock, start.plusDays(20));
            JsonNode later = fetch("/api/vacancies?status=OPEN");
            for (JsonNode x : later) if (x.get("id").asLong() == vid) {
                assertThat(x.get("daysOpen").asInt()).isEqualTo(14);            // 10 + 4 after resuming
                assertThat(x.get("daysOnHold").asInt()).isEqualTo(6);
            }

            // a held vacancy can be cancelled; the hold days stop there
            send(post(base + "/hold"), Map.of(), 200);
            TestDate.set(clock, start.plusDays(23));
            JsonNode cancelled = send(post(base + "/cancel"), Map.of("reason", "No longer needed"), 200);
            assertThat(cancelled.get("status").asText()).isEqualTo("CANCELLED");
            assertThat(cancelled.get("daysOnHold").asInt()).isEqualTo(9);
        } finally {
            TestDate.reset(clock);
        }
    }
}
