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

/** "Waiting to join" before the hire date; after joining, a reminder to replace a system-made Employee ID. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-joining-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class JoiningIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-join")) {
            AppUser a = new AppUser("qa-join", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-join").authorities(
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

    private boolean inNewIds(long id) throws Exception {
        for (JsonNode n : fetch("/api/actions").get("newIds")) if (n.get("employeePk").asLong() == id) return true;
        return false;
    }

    @Test
    void waitingToJoinThenSetTheRealEmployeeId() throws Exception {
        LocalDate today = clock.today();
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-JOIN-1", "projectId", projectId,
                "startDate", today.minusMonths(2).toString(), "endDate", today.plusMonths(10).toString(),
                "lineItems", List.of(Map.of("lineNumber", "1", "description", "Dev", "monthlyRate", 30000, "headcount", 4))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();

        // joins in 10 days, ID made by the system -> Waiting to join, no reminder yet
        JsonNode future = send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Future Joiner", "email", "future.joiner@example.test",
                "phone", "+201000000401", "role", "Dev", "hireDate", today.plusDays(10).toString(), "lineItemId", line), 201);
        long futureId = future.get("id").asLong();
        assertThat(future.get("status").asText()).isEqualTo("WAITING_TO_JOIN");
        assertThat(future.get("systemEmployeeId").asBoolean()).isTrue();
        boolean listed = false;
        for (JsonNode e : fetch("/api/employees?status=WAITING_TO_JOIN")) if (e.get("id").asLong() == futureId) listed = true;
        assertThat(listed).isTrue();
        for (JsonNode e : fetch("/api/employees?status=HIRED")) assertThat(e.get("id").asLong()).isNotEqualTo(futureId);
        assertThat(inNewIds(futureId)).isFalse();

        // the Add candidate form sends the generated ID it showed (auto-generate ticked): still a temporary ID
        String shown = fetch("/api/employees/next-id").get("employeeId").asText();
        JsonNode fromForm = send(post("/api/employees"), Map.of("autoGenerateId", true, "employeeId", shown, "fullName", "Form Joiner",
                "email", "form.joiner@example.test", "phone", "+201000000404", "role", "Dev", "hireDate", today.plusDays(10).toString(),
                "lineItemId", line, "additionalHeadcount", true), 201);
        assertThat(fromForm.get("employeeId").asText()).isEqualTo(shown);
        assertThat(fromForm.get("systemEmployeeId").asBoolean()).isTrue();

        // joined yesterday with a system ID -> Hired, and the reminder lists them
        JsonNode joined = send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Fresh Joiner", "email", "fresh.joiner@example.test",
                "phone", "+201000000402", "role", "Dev", "hireDate", today.minusDays(1).toString(), "lineItemId", line, "additionalHeadcount", true), 201);
        long joinedId = joined.get("id").asLong();
        assertThat(joined.get("status").asText()).isEqualTo("HIRED");
        assertThat(inNewIds(joinedId)).isTrue();

        // giving them their real HR code clears the reminder
        JsonNode d = fetch("/api/employees/" + joinedId);
        send(put("/api/employees/" + joinedId), Map.of("employeeId", "HR-9001", "fullName", d.get("fullName").asText(),
                "email", d.get("email").asText(), "phone", d.get("phone").asText(), "role", "Dev", "hireDate", d.get("hireDate").asText()), 200);
        assertThat(inNewIds(joinedId)).isFalse();
        assertThat(fetch("/api/employees/" + joinedId).get("systemEmployeeId").asBoolean()).isFalse();

        // a typed-in ID is never flagged; "keep this ID" clears a flagged one
        JsonNode typed = send(post("/api/employees"), Map.of("employeeId", "HR-9002", "fullName", "Typed Code", "email", "typed.code@example.test",
                "phone", "+201000000403", "role", "Dev", "hireDate", today.minusDays(3).toString(), "lineItemId", line, "additionalHeadcount", true), 201);
        assertThat(typed.get("systemEmployeeId").asBoolean()).isFalse();
        send(put("/api/employees/" + futureId + "/confirm-employee-id"), Map.of(), 200);
        assertThat(fetch("/api/employees/" + futureId).get("systemEmployeeId").asBoolean()).isFalse();
    }
}
