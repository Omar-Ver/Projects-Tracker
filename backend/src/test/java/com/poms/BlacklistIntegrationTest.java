package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.service.ClockService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.time.LocalDate;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Blacklisted people can't be added again or re-hired without an approved request. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-blacklist-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class BlacklistIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;

    @BeforeEach
    void setUp() {
        account("qa-bl-admin", EnumSet.allOf(Permission.class));
        account("qa-bl-hr", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EMPLOYEES_ADD, Permission.EMPLOYEES_FILL,
                Permission.EMPLOYEES_RESIGN, Permission.SEE_SALARY));
        account("qa-bl-keeper", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.BLACKLIST));
        account("qa-bl-approver", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.BLACKLIST_APPROVE, Permission.NOTIFY_EMPLOYEE_CHANGES));
        account("qa-bl-watcher", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.NOTIFY_EMPLOYEE_CHANGES));
    }

    private void account(String name, Set<Permission> perms) {
        if (users.existsByUsername(name)) return;
        AppUser u = new AppUser(name, "QA", encoder.encode("qa-pass-123"), UserRole.CUSTOM);
        u.setPermissionSet(perms);
        u.setMustChangePassword(false);
        users.save(u);
    }

    private MockMvc as(String name) {
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(name).authorities(new SimpleGrantedAuthority("PERM_SEE_EMPLOYEES")))).build();
    }

    private JsonNode call(MockMvc mvc, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType("application/json").content(json.writeValueAsString(body));
        var res = mvc.perform(req).andReturn().getResponse();
        String s = res.getContentAsString();
        assertThat(res.getStatus()).as(s).isEqualTo(expected);
        return s.isBlank() ? null : json.readTree(s);
    }

    @Test
    void reHiringABlacklistedPersonNeedsAnApprovedRequest() throws Exception {
        MockMvc admin = as("qa-bl-admin"), hr = as("qa-bl-hr"), keeper = as("qa-bl-keeper"), approver = as("qa-bl-approver");
        LocalDate t = clock.today();
        long projectId = call(admin, get("/api/projects"), null, 200).get(0).get("id").asLong();
        JsonNode po = call(admin, post("/api/purchase-orders"), Map.of("poNumber", "PO-BLACK", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(1).toString(), "endDate", t.plusMonths(11).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 5))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();
        long v1 = call(admin, post("/api/vacancies"), Map.of("projectId", projectId, "role", "Java Dev", "seniority", "Mid", "lineItemId", line), 201).get("id").asLong();

        // someone who dropped the offer, then blacklisted
        long pk = call(admin, post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Black Listed", "email", "black@example.test",
                "phone", "+201240009911", "role", "Java Dev", "hireDate", t.plusDays(20).toString(), "vacancyId", v1), 201).get("id").asLong();
        call(hr, post("/api/employees/" + pk + "/drop"), Map.of("reason", "No-show"), 200);
        call(hr, put("/api/employees/" + pk + "/blacklist"), Map.of("reason", "No-show twice"), 403);
        call(keeper, put("/api/employees/" + pk + "/blacklist"), Map.of("reason", ""), 400);
        call(keeper, put("/api/employees/" + pk + "/blacklist"), Map.of("reason", "No-show twice"), 200);
        JsonNode d = call(keeper, get("/api/employees/" + pk), null, 200);
        assertThat(d.get("blacklisted").asBoolean()).isTrue();
        assertThat(d.get("blacklistReason").asText()).isEqualTo("No-show twice");
        // the reason only for those dealing with the blacklist
        assertThat(call(hr, get("/api/employees/" + pk), null, 200).get("blacklistReason").isNull()).isTrue();

        // no direct re-hire
        long v2 = call(admin, post("/api/vacancies"), Map.of("projectId", projectId, "role", "QA Engineer", "seniority", "Mid", "lineItemId", line, "allowDuplicate", true), 201).get("id").asLong();
        Map<String, Object> rehire = new HashMap<>(Map.of("hireDate", t.plusDays(5).toString(), "vacancyId", v2, "monthlySalary", 20000));
        assertThat(call(hr, post("/api/employees/" + pk + "/rehire"), rehire, 422).toString()).contains("blacklisted");

        // adding someone with their phone: the duplicate check names them, adding is refused with the blacklist marker
        JsonNode u = call(hr, get("/api/employees/check-unique").param("phone", "+20 124 000 9911"), null, 200);
        assertThat(u.get("blacklisted").isNull()).as(u.toString()).isFalse();
        assertThat(u.get("blacklisted").get("employeePk").asLong()).isEqualTo(pk);
        assertThat(u.get("blacklisted").get("canRequest").asBoolean()).isTrue();
        assertThat(u.get("blacklisted").get("fields").toString()).contains("phone");
        assertThat(call(hr, post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Same Person", "phone", "+201240009911",
                "role", "Java Dev", "hireDate", t.plusDays(5).toString(), "vacancyId", v2), 409).toString()).contains("blacklisted");
        int people = call(admin, get("/api/employees"), null, 200).size();

        // sent for approval (one at a time)
        long r1 = call(hr, post("/api/rehire-requests"), Map.of("employeePk", pk, "source", "ADD", "rehire", rehire, "summary", "On vacancy #" + v2), 200).get("id").asLong();
        call(hr, post("/api/rehire-requests"), Map.of("employeePk", pk, "source", "REHIRE", "rehire", rehire), 409);
        call(hr, post("/api/rehire-requests/" + r1 + "/approve"), Map.of(), 403);
        assertThat(call(approver, get("/api/actions"), null, 200).get("approvals").toString()).contains("Black Listed");
        assertThat(call(hr, get("/api/actions"), null, 200).get("approvals")).isEmpty();

        // the position was filled meanwhile: approving fails and changes nothing
        call(admin, post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Someone Else", "role", "Java Dev",
                "hireDate", t.plusDays(5).toString(), "vacancyId", v2), 201);
        call(approver, post("/api/rehire-requests/" + r1 + "/approve"), Map.of(), 422);
        assertThat(call(hr, get("/api/employees/" + pk + "/rehire-requests"), null, 200).get(0).get("status").asText()).isEqualTo("PENDING");
        assertThat(call(hr, get("/api/employees/" + pk), null, 200).get("status").asText()).isEqualTo("RESIGNED");

        // declined (with a reason): the requester is told
        call(approver, post("/api/rehire-requests/" + r1 + "/decline"), Map.of("note", ""), 422);
        call(approver, post("/api/rehire-requests/" + r1 + "/decline"), Map.of("note", "Not this time"), 200);
        JsonNode told = call(hr, get("/api/actions"), null, 200).get("decisions");
        assertThat(told.toString()).contains("DECLINED").contains("Not this time");
        call(hr, post("/api/actions/read"), Map.of("kind", "REHIRE_DECISION", "keys", List.of(String.valueOf(r1))), 204);
        assertThat(call(hr, get("/api/actions"), null, 200).get("decisions")).isEmpty();

        // approved: carried out on the same profile (no new record), with the requester's salary
        long v3 = call(admin, post("/api/vacancies"), Map.of("projectId", projectId, "role", "DevOps Engineer", "seniority", "Mid", "lineItemId", line, "allowDuplicate", true), 201).get("id").asLong();
        rehire.put("vacancyId", v3);
        long r2 = call(hr, post("/api/rehire-requests"), Map.of("employeePk", pk, "source", "REHIRE", "rehire", rehire), 200).get("id").asLong();
        JsonNode back = call(approver, post("/api/rehire-requests/" + r2 + "/approve"), Map.of("note", "Second chance"), 200);
        assertThat(back.get("id").asLong()).isEqualTo(pk);
        assertThat(back.get("status").asText()).isEqualTo("WAITING_TO_JOIN");
        assertThat(call(admin, get("/api/employees/" + pk), null, 200).get("monthlySalary").decimalValue()).isEqualByComparingTo("20000");
        assertThat(call(admin, get("/api/employees"), null, 200).size()).isEqualTo(people + 1);   // + "Someone Else" only
        JsonNode filled = null;
        for (JsonNode v : call(admin, get("/api/vacancies"), null, 200)) if (v.get("id").asLong() == v3) filled = v;
        assertThat(filled.get("status").asText()).isEqualTo("FILLED");
        assertThat(call(hr, get("/api/actions"), null, 200).get("decisions").toString()).contains("APPROVED");
        call(approver, post("/api/rehire-requests/" + r2 + "/decline"), Map.of("note", "late"), 422);

        // blacklist news reaches only people who deal with the blacklist
        assertThat(call(as("qa-bl-watcher"), get("/api/actions"), null, 200).get("changes").toString()).doesNotContain("BLACKLISTED").doesNotContain("REHIRE_");
        assertThat(call(approver, get("/api/actions"), null, 200).get("changes").toString()).contains("EMPLOYEE_BLACKLISTED");

        // taken off the blacklist
        call(hr, delete("/api/employees/" + pk + "/blacklist"), null, 403);
        call(keeper, delete("/api/employees/" + pk + "/blacklist"), null, 200);
        assertThat(call(keeper, get("/api/employees/" + pk), null, 200).get("blacklisted").asBoolean()).isFalse();
    }
}
