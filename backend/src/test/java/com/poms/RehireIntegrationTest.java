package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.service.ClockService;
import com.poms.service.EmployeeService;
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

/** Re-hiring someone who left: a new period on the same profile, the earlier one kept, nothing billed for the gap. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-rehire-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class RehireIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-rehire")) {
            AppUser a = new AppUser("qa-rehire", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-rehire").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
    }

    private JsonNode call(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    /** What the month's invoice bills for this person (0 when nothing). */
    private java.math.BigDecimal billed(YearMonth m, String name) throws Exception {
        java.math.BigDecimal sum = java.math.BigDecimal.ZERO;
        for (JsonNode l : call(get("/api/invoices/preview").param("year", "" + m.getYear()).param("month", "" + m.getMonthValue()), null, 200).get("lines"))
            if (name.equals(l.get("employeeName").asText())) sum = sum.add(l.get("amount").decimalValue());
        return sum;
    }

    @Test
    void aLeaverComesBackWithTheirHistoryKept() throws Exception {
        LocalDate t = clock.today();
        YearMonth now = YearMonth.from(t);
        long projectId = call(get("/api/projects"), null, 200).get(0).get("id").asLong();
        JsonNode po = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-REHIRE-1", "projectId", projectId, "currency", "EGP",
                "startDate", now.minusMonths(8).atDay(1).toString(), "endDate", now.plusMonths(4).atEndOfMonth().toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 4))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();

        // worked 6 to 4 months ago, then the contract ended
        String name = "Rami Returning";
        JsonNode a = call(post("/api/employees"), new HashMap<>(Map.of("autoGenerateId", true, "fullName", name, "email", "rehire1@example.test",
                "phone", "+201220009991", "role", "Dev", "hireDate", now.minusMonths(6).atDay(1).toString(), "lineItemId", line)), 201);
        long id = a.get("id").asLong();
        LocalDate lwd = now.minusMonths(4).atEndOfMonth();
        JsonNode ended = call(post("/api/employees/renewals/terminate"), Map.of("items", List.of(
                Map.of("employeeId", id, "lastWorkingDay", lwd.toString(), "keepPosition", false, "reason", "Project paused"))), 200);
        assertThat(ended.get("succeeded").asInt()).isEqualTo(1);
        call(post("/api/system/lifecycle/run"), null, 200);
        JsonNode left = call(get("/api/employees/" + id), null, 200);
        assertThat(left.get("status").asText()).isEqualTo("RESIGNED");
        assertThat(left.get("exitType").asText()).isEqualTo("CONTRACT_END");

        YearMonth worked = now.minusMonths(5), gap = now.minusMonths(2), back = now.minusMonths(1);
        java.math.BigDecimal workedBefore = billed(worked, name);
        assertThat(workedBefore).isEqualByComparingTo("30000");
        assertThat(billed(gap, name)).isEqualByComparingTo("0");

        // not before they left, and not someone else's Employee ID
        call(post("/api/employees/" + id + "/rehire"), Map.of("hireDate", lwd.toString()), 422);
        String otherId = call(get("/api/employees"), null, 200).get(0).get("employeeId").asText();
        call(post("/api/employees/" + id + "/rehire"), Map.of("hireDate", back.atDay(1).toString(), "employeeId", otherId), 409);

        // back from last month, with a new Employee ID and salary, on the same line
        JsonNode r = call(post("/api/employees/" + id + "/rehire"), Map.of("hireDate", back.atDay(1).toString(), "employeeId", "RH-77001",
                "monthlySalary", 15000, "lineItemId", line), 200);
        assertThat(r.get("status").asText()).isEqualTo("HIRED");
        assertThat(r.get("employeeId").asText()).isEqualTo("RH-77001");
        assertThat(r.get("hireDate").asText()).isEqualTo(back.atDay(1).toString());
        assertThat(r.get("lastWorkingDay").isNull()).isTrue();
        assertThat(r.get("resignationReason").isNull()).isTrue();
        assertThat(r.get("exitType").isNull()).isTrue();
        assertThat(r.get("currentAssignment").get("startDate").asText()).isEqualTo(back.atDay(1).toString());
        assertThat(r.get("poHistory").size()).isGreaterThanOrEqualTo(1);

        JsonNode periods = call(get("/api/employees/" + id + "/employment-periods"), null, 200);
        assertThat(periods.size()).isEqualTo(1);
        assertThat(periods.get(0).get("lastWorkingDay").asText()).isEqualTo(lwd.toString());
        assertThat(periods.get(0).get("exitType").asText()).isEqualTo("CONTRACT_END");
        assertThat(periods.get(0).get("reason").asText()).isEqualTo("Project paused");
        assertThat(periods.get(0).get("employeeId").asText()).isEqualTo(a.get("employeeId").asText());

        // billing: the old months as before, nothing for the gap, the new period from the new hire date
        assertThat(billed(worked, name)).isEqualByComparingTo(workedBefore);
        assertThat(billed(gap, name)).isEqualByComparingTo("0");
        assertThat(billed(back, name)).isEqualByComparingTo("30000");

        // the daily job leaves them hired; re-hiring someone who is working is refused
        call(post("/api/system/lifecycle/run"), null, 200);
        assertThat(call(get("/api/employees/" + id), null, 200).get("status").asText()).isEqualTo("HIRED");
        call(post("/api/employees/" + id + "/rehire"), Map.of("hireDate", t.plusDays(1).toString()), 422);
    }

    @Test
    void aFutureReturnWaitsToJoinWithoutAPo() throws Exception {
        LocalDate t = clock.today();
        long projectId = call(get("/api/projects"), null, 200).get(0).get("id").asLong();
        long line = call(post("/api/purchase-orders"), Map.of("poNumber", "PO-REHIRE-2", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(6).toString(), "endDate", t.plusMonths(6).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "QA", "monthlyRate", 20000, "headcount", 2))), 201)
                .get("lineItems").get(0).get("id").asLong();
        JsonNode a = call(post("/api/employees"), new HashMap<>(Map.of("autoGenerateId", true, "fullName", "Sara Later", "email", "rehire2@example.test",
                "phone", "+201220009992", "role", "QA", "hireDate", t.minusMonths(3).toString(), "lineItemId", line)), 201);
        long id = a.get("id").asLong();
        call(put("/api/employees/" + id + "/resign"), Map.of("reason", "Moving abroad", "requireReplacement", false), 200);
        call(put("/api/employees/" + id + "/last-working-day"), Map.of("lastWorkingDay", t.minusDays(10).toString(), "requireReplacement", false), 200);
        call(post("/api/system/lifecycle/run"), null, 200);
        assertThat(call(get("/api/employees/" + id), null, 200).get("status").asText()).isEqualTo("RESIGNED");

        JsonNode r = call(post("/api/employees/" + id + "/rehire"), Map.of("hireDate", t.plusDays(14).toString()), 200);
        assertThat(r.get("status").asText()).isEqualTo("WAITING_TO_JOIN");
        assertThat(r.get("employeeId").asText()).isEqualTo(a.get("employeeId").asText());   // same details as before
        assertThat(r.get("currentAssignment").isNull()).isTrue();
        assertThat(call(get("/api/employees/" + id + "/employment-periods"), null, 200).get(0).get("reason").asText()).isEqualTo("Moving abroad");
    }
}
