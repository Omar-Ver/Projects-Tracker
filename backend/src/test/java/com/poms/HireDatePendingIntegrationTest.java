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

/** A position filled before the hiring date is known: held but not billed, reminded every 2 days, then set. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-hire-pending-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class HireDatePendingIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-hire-pending")) {
            AppUser a = new AppUser("qa-hire-pending", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-hire-pending").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
    }

    private JsonNode call(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private Map<String, Object> hire(String name, String phone, long lineId) {
        Map<String, Object> m = new HashMap<>(Map.of("autoGenerateId", true, "fullName", name, "email", phone + "@example.test",
                "phone", phone, "role", "Dev", "lineItemId", lineId, "hireDatePending", true));
        return m;
    }

    @Test
    void aPositionFilledBeforeTheHiringDateIsKnown() throws Exception {
        LocalDate today = clock.today();
        long projectId = call(post("/api/projects"), Map.of("name", "Pending Hire Project"), 201).get("id").asLong();
        JsonNode po = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-PENDING", "projectId", projectId, "currency", "EGP",
                "startDate", today.minusMonths(2).withDayOfMonth(1).toString(), "endDate", today.plusMonths(10).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 1))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();

        // filled with no hiring date: waiting to join, not on the line, the date shows empty
        JsonNode e = call(post("/api/employees"), hire("Pending Person", "+201230008801", line), 201);
        long id = e.get("id").asLong();
        assertThat(e.get("hireDatePending").asBoolean()).isTrue();
        assertThat(e.get("hireDate").isNull()).isTrue();
        assertThat(e.get("status").asText()).isEqualTo("WAITING_TO_JOIN");
        assertThat(e.get("currentAssignment").isNull()).isTrue();
        // the slot is still theirs: nobody else can be added on that line
        mvc.perform(post("/api/employees").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(new HashMap<>(Map.of("autoGenerateId", true, "fullName", "Second Person", "email", "second@example.test",
                        "phone", "+201230008802", "role", "Dev", "hireDate", today.toString(), "lineItemId", line, "additionalHeadcount", true)))))
                .andExpect(result -> assertThat(result.getResponse().getStatus()).isNotEqualTo(201));
        // without a hiring date, and not ticked as unknown: refused
        Map<String, Object> noDate = hire("No Date", "+201230008803", line); noDate.remove("hireDatePending");
        call(post("/api/employees"), noDate, 422);

        // reminded now; "later" hides it for 2 days, then it comes back
        assertThat(call(get("/api/actions/hire-date-reminders"), null, 200).toString()).contains("Pending Person");
        call(post("/api/actions/hire-date-reminders/snooze"), Map.of("employeeIds", List.of(id)), 204);
        assertThat(call(get("/api/actions/hire-date-reminders"), null, 200).toString()).doesNotContain("Pending Person");
        call(put("/api/system/date"), Map.of("date", today.plusDays(2).toString()), 200);
        assertThat(call(get("/api/actions/hire-date-reminders"), null, 200).toString()).contains("Pending Person");
        call(delete("/api/system/date"), null, 200);

        // the profile can still be edited while the date is unknown (the date comes back empty)
        JsonNode d = call(get("/api/employees/" + id), null, 200);
        Map<String, Object> edit = new HashMap<>(Map.of("fullName", "Pending Person", "role", "Senior Dev", "email", d.get("email").asText(), "phone", d.get("phone").asText()));
        edit.put("hireDate", null);
        assertThat(call(put("/api/employees/" + id), edit, 200).get("role").asText()).isEqualTo("Senior Dev");

        // the date is set: on the line from that day, no more reminders
        LocalDate start = today.plusDays(5);
        JsonNode set = call(put("/api/employees/" + id + "/hire-date"), Map.of("hireDate", start.toString()), 200);
        assertThat(set.get("hireDatePending").asBoolean()).isFalse();
        assertThat(set.get("hireDate").asText()).isEqualTo(start.toString());
        assertThat(set.get("currentAssignment").get("startDate").asText()).isEqualTo(start.toString());
        assertThat(set.get("contractEndDate").isNull()).isFalse();
        assertThat(call(get("/api/actions/hire-date-reminders"), null, 200).toString()).doesNotContain("Pending Person");
        call(put("/api/employees/" + id + "/hire-date"), Map.of("hireDate", start.toString()), 422);   // only once
    }
}
