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
import org.springframework.mock.web.MockMultipartFile;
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

/** A candidate waiting to join drops the offer (the position opens again); personal documents need their own permission. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-drop-docs-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class DropAndPersonalDocumentsIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;

    @BeforeEach
    void setUp() {
        account("qa-drop-admin", EnumSet.allOf(Permission.class));
        account("qa-hr", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EDIT_NAME_ID, Permission.EDIT_CONTACTS, Permission.EDIT_HR, Permission.EDIT_SKILLS, Permission.EDIT_SALARY, Permission.EDIT_BUDGET, Permission.BULK_EDIT, Permission.EMPLOYEE_FILES, Permission.PAST_PO_WORK, Permission.REWARDS_EDIT, Permission.EMPLOYEES_RESIGN));
        account("qa-docs", EnumSet.of(Permission.SEE_EMPLOYEES, Permission.PERSONAL_DOCS));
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
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isBlank() ? null : json.readTree(s);
    }

    @Test
    void aCandidateWhoDropsTheOfferOpensThePositionAgain() throws Exception {
        MockMvc admin = as("qa-drop-admin");
        LocalDate t = clock.today();
        long projectId = call(admin, get("/api/projects"), null, 200).get(0).get("id").asLong();
        JsonNode po = call(admin, post("/api/purchase-orders"), Map.of("poNumber", "PO-DROP", "projectId", projectId, "currency", "EGP",
                "startDate", t.minusMonths(1).toString(), "endDate", t.plusMonths(11).toString(),
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 2))), 201);
        long line = po.get("lineItems").get(0).get("id").asLong();
        long vacancy = call(admin, post("/api/vacancies"), Map.of("projectId", projectId, "role", "Java Dev", "seniority", "Mid", "lineItemId", line), 201).get("id").asLong();
        Map<String, Object> p = new HashMap<>(Map.of("autoGenerateId", true, "fullName", "Late Starter", "email", "late@example.test",
                "phone", "+201240009901", "role", "Java Dev", "hireDate", t.plusDays(20).toString(), "vacancyId", vacancy));
        long pk = call(admin, post("/api/employees"), p, 201).get("id").asLong();
        assertThat(call(admin, get("/api/employees/" + pk), null, 200).get("status").asText()).isEqualTo("WAITING_TO_JOIN");

        // the reason is required; only someone allowed to record resignations may do it
        call(admin, post("/api/employees/" + pk + "/drop"), Map.of("reason", ""), 400);
        call(as("qa-docs"), post("/api/employees/" + pk + "/drop"), Map.of("reason", "Took another offer"), 403);
        JsonNode r = call(as("qa-hr"), post("/api/employees/" + pk + "/drop"), Map.of("reason", "Took another offer"), 200);
        assertThat(r.get("employee").get("exitType").asText()).isEqualTo("DROPPED");
        assertThat(r.get("employee").get("resignationReason").asText()).isEqualTo("Took another offer");
        long again = r.get("vacancyCreated").get("id").asLong();
        assertThat(again).isNotEqualTo(vacancy);

        // the new position is open on the same line as a plain vacancy: they never joined, so nobody "replaces" them
        JsonNode open = null;
        for (JsonNode v : call(admin, get("/api/vacancies"), null, 200)) if (v.get("id").asLong() == again) open = v;
        assertThat(open.get("status").asText()).isEqualTo("OPEN");
        assertThat(open.get("vacatedByName").isNull()).isTrue();
        assertThat(open.get("vacatedById").isNull()).isTrue();
        assertThat(open.get("lineItemId").asLong()).isEqualTo(line);
        assertThat(open.get("role").asText()).isEqualTo("Java Dev");
        // their allocation, which never started, is gone
        JsonNode detail = call(admin, get("/api/employees/" + pk), null, 200);
        assertThat(detail.get("poHistory")).isEmpty();
        assertThat(detail.get("currentAssignment").isNull()).isTrue();

        // they never join, so nothing on their profile counts as missing
        for (JsonNode e : call(admin, get("/api/employees?status=DROPPED"), null, 200))
            if (e.get("id").asLong() == pk) assertThat(e.get("missing")).isEmpty();
        // listed under Dropped, not Resigned; can't drop twice
        assertThat(call(admin, get("/api/employees?status=DROPPED"), null, 200).toString()).contains("Late Starter");
        assertThat(call(admin, get("/api/employees?status=RESIGNED"), null, 200).toString()).doesNotContain("Late Starter");
        call(admin, post("/api/employees/" + pk + "/drop"), Map.of("reason", "again"), 422);
        // someone already working can't drop
        call(admin, post("/api/employees/1/drop"), Map.of("reason", "x"), 422);
    }

    @Test
    void personalDocumentsAreOnlyForPeopleAllowedToSeeThem() throws Exception {
        MockMvc docs = as("qa-docs"), hr = as("qa-hr");
        byte[] pdf = "%PDF-1.4 passport".getBytes();
        JsonNode d = json.readTree(docs.perform(multipart("/api/employees/2/documents")
                        .file(new MockMultipartFile("file", "passport.pdf", "application/pdf", pdf)).param("docType", "passport").param("note", "A12345678"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(d.get("docType").asText()).isEqualTo("Passport");
        long id = d.get("id").asLong();

        // someone without the permission: no list, no file, no upload, no delete, even as an editor of employees
        call(hr, get("/api/employees/2/documents"), null, 403);
        call(hr, get("/api/employees/2/documents/" + id + "/file"), null, 403);
        hr.perform(multipart("/api/employees/2/documents").file(new MockMultipartFile("file", "id.pdf", "application/pdf", pdf)))
                .andExpect(status().isForbidden());
        call(hr, delete("/api/employees/2/documents/" + id), null, 403);
        // ... and the ordinary files never show or serve it
        assertThat(call(hr, get("/api/employees/2/attachments"), null, 200)).isEmpty();
        call(hr, get("/api/employees/2/attachments/" + id + "/file"), null, 404);
        call(hr, delete("/api/employees/2/attachments/" + id), null, 404);

        // with the permission
        assertThat(call(docs, get("/api/employees/2/documents"), null, 200)).hasSize(1);
        assertThat(docs.perform(get("/api/employees/2/documents/" + id + "/file")).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray()).isEqualTo(pdf);
        assertThat(call(docs, put("/api/employees/2/documents/" + id), Map.of("note", "Expires 2030", "docType", "National ID"), 200).get("docType").asText()).isEqualTo("National ID");
        // an e-mail isn't a personal document
        docs.perform(multipart("/api/employees/2/documents").file(new MockMultipartFile("file", "x.eml", "message/rfc822", "From: a@b.test\r\nSubject: x\r\n\r\nx".getBytes())))
                .andExpect(status().is(422));
        call(docs, delete("/api/employees/2/documents/" + id), null, 200);
        assertThat(call(docs, get("/api/employees/2/documents"), null, 200)).isEmpty();
    }
}
