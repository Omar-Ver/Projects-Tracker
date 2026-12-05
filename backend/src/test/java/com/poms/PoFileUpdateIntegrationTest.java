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
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Updating an existing PO from a file: changed lines updated, new lines added, others untouched, all or nothing. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-po-file-update-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class PoFileUpdateIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-pofile")) {
            AppUser a = new AppUser("qa-pofile", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-pofile").authorities(new SimpleGrantedAuthority("PERM_NONE")))).build();
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        String s = mvc.perform(req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private static Map<String, Object> line(String no, String desc, Object rate, Object hc) {
        Map<String, Object> m = new HashMap<>();
        m.put("lineNumber", no); m.put("description", desc); m.put("monthlyRate", rate); m.put("headcount", hc);
        return m;
    }

    @Test
    void updatesChangedLinesAddsNewOnesAndKeepsTheRest() throws Exception {
        long projectId = json.readTree(mvc.perform(get("/api/projects")).andReturn().getResponse().getContentAsString()).get(0).get("id").asLong();
        JsonNode po = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-FILE-1", "projectId", projectId, "currency", "EGP",
                "startDate", "2026-01-01", "endDate", "2026-12-31",
                "lineItems", List.of(line("10", "Java", 1000, 2), line("20", "QA", 500, 1), line("30", "BA", 800, 1))), 201);
        long id = po.get("id").asLong();

        // file: line 10 new rate + headcount, line 20 the same, line 40 new; line 30 isn't in the file; period extended
        Map<String, Object> body = new HashMap<>();
        body.put("startDate", "2026-01-01"); body.put("endDate", "2027-06-30"); body.put("spocName", "File Spoc");
        body.put("lines", List.of(line("10", null, 1200, 3), line("40", "DevOps", 900, 1)));
        body.put("applyRateToCurrent", false);
        JsonNode after = send(put("/api/purchase-orders/" + id + "/from-file"), body, 200);

        assertThat(after.get("endDate").asText()).isEqualTo("2027-06-30");
        assertThat(after.get("spocName").asText()).isEqualTo("File Spoc");
        Map<String, JsonNode> byNo = new HashMap<>();
        after.get("lineItems").forEach(l -> byNo.put(l.get("lineNumber").asText(), l));
        assertThat(byNo).containsOnlyKeys("10", "20", "30", "40");
        assertThat(byNo.get("10").get("monthlyRate").decimalValue()).isEqualByComparingTo("1200");
        assertThat(byNo.get("10").get("headcount").decimalValue()).isEqualByComparingTo("3");
        assertThat(byNo.get("10").get("description").asText()).isEqualTo("Java");                 // empty in the file: kept
        assertThat(byNo.get("10").get("allocatedAmount").decimalValue()).isEqualByComparingTo("64800"); // 1200 x 3 x 18 months
        assertThat(byNo.get("30").get("monthlyRate").decimalValue()).isEqualByComparingTo("800");      // not in the file: kept
        assertThat(byNo.get("40").get("description").asText()).isEqualTo("DevOps");

        // a new line without a rate is refused and nothing of the request is saved
        Map<String, Object> bad = new HashMap<>();
        bad.put("currency", "USD");
        bad.put("lines", List.of(line("50", "Ops", null, 1)));
        send(put("/api/purchase-orders/" + id + "/from-file"), bad, 422);
        JsonNode again = json.readTree(mvc.perform(get("/api/purchase-orders/" + id)).andReturn().getResponse().getContentAsString());
        assertThat(again.get("currency").asText()).isEqualTo("EGP");
        assertThat(again.get("lineItems")).hasSize(4);
    }
}
