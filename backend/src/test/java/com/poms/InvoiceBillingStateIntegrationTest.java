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

/** Which POs of a billing month are invoiced, partly invoiced or not yet. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-billing-state-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class InvoiceBillingStateIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-billing")) {
            AppUser a = new AppUser("qa-billing", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-billing").authorities(new SimpleGrantedAuthority("PERM_ADMIN")))).build();
    }

    private JsonNode call(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        if (body != null) req = req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String s = mvc.perform(req).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private JsonNode state(JsonNode month, String po) {
        for (JsonNode p : month.get("pos")) if (p.get("poNumber").asText().equals(po)) return p;
        return null;
    }

    @Test
    void reminderOfPosNotInvoicedForTheMonth() throws Exception {
        LocalDate t = clock.today().minusMonths(1);   // last month: fully billable
        int y = t.getYear(), m = t.getMonthValue();
        long projectId = call(post("/api/projects"), Map.of("name", "Billing State Project"), 201).get("id").asLong();
        long[] lines = new long[2];
        String[] numbers = {"PO-BILL-A", "PO-BILL-B"};
        for (int i = 0; i < 2; i++) {
            JsonNode po = call(post("/api/purchase-orders"), Map.of("poNumber", numbers[i], "projectId", projectId, "currency", "EGP",
                    "startDate", t.minusMonths(3).withDayOfMonth(1).toString(), "endDate", t.plusMonths(6).toString(),
                    "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 30000, "headcount", 1))), 201);
            lines[i] = po.get("lineItems").get(0).get("id").asLong();
            call(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Biller " + i, "email", "biller" + i + "@example.test",
                    "phone", "+2012300010" + i, "role", "Dev", "hireDate", t.minusMonths(2).toString(), "lineItemId", lines[i]), 201);
        }

        JsonNode before = call(get("/api/invoices/billing-state").param("year", "" + y).param("month", "" + m), null, 200);
        assertThat(state(before, "PO-BILL-A").get("state").asText()).isEqualTo("NOT_INVOICED");
        assertThat(state(before, "PO-BILL-A").get("billable").decimalValue()).isEqualByComparingTo("30000");
        assertThat(state(before, "PO-BILL-A").get("projectName").asText()).isEqualTo("Billing State Project");
        assertThat(state(before, "PO-BILL-A").get("people").asInt()).isEqualTo(1);

        // invoice PO A only: A is invoiced, B is still to do
        call(post("/api/invoices"), Map.of("year", y, "month", m, "poNumber", "PO-BILL-A"), 201);
        JsonNode after = call(get("/api/invoices/billing-state").param("year", "" + y).param("month", "" + m), null, 200);
        assertThat(state(after, "PO-BILL-A").get("state").asText()).isEqualTo("INVOICED");
        assertThat(state(after, "PO-BILL-B").get("state").asText()).isEqualTo("NOT_INVOICED");
        assertThat(after.get("notInvoiced").asInt()).isEqualTo(before.get("notInvoiced").asInt() - 1);
    }

    @Test
    void severalIssuedInvoicesDownloadAsOneZipAndDeleteTogether() throws Exception {
        LocalDate t = clock.today().minusMonths(1);
        int y = t.getYear(), m = t.getMonthValue();
        long a = call(post("/api/invoices"), Map.of("year", y, "month", m), 201).get("summary").get("id").asLong();
        long b = call(post("/api/invoices"), Map.of("year", y, "month", m), 201).get("summary").get("id").asLong();
        for (String format : List.of("pdf", "sheet", "xlsx", "csv")) {
            var res = mvc.perform(get("/api/invoices/bulk-export").param("ids", a + "," + b).param("format", format))
                    .andExpect(status().isOk()).andReturn().getResponse();
            assertThat(res.getContentType()).isEqualTo("application/zip");
            List<String> names = new java.util.ArrayList<>();
            try (var zip = new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(res.getContentAsByteArray()))) {
                for (var e = zip.getNextEntry(); e != null; e = zip.getNextEntry()) {
                    names.add(e.getName());
                    assertThat(zip.readAllBytes().length).isGreaterThan(0);
                }
            }
            assertThat(names).hasSize(2).doesNotHaveDuplicates();
            assertThat(names).allMatch(n -> n.endsWith(format.equals("pdf") ? ".pdf" : format.equals("csv") ? ".csv" : ".xlsx"));
        }
        // a file in the zip is the same as its single download
        byte[] single = mvc.perform(get("/api/invoices/" + a + "/export").param("format", "csv")).andReturn().getResponse().getContentAsByteArray();
        var zipped = mvc.perform(get("/api/invoices/bulk-export").param("ids", "" + a).param("format", "csv")).andReturn().getResponse().getContentAsByteArray();
        try (var zip = new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(zipped))) {
            zip.getNextEntry();
            assertThat(zip.readAllBytes()).isEqualTo(single);
        }

        JsonNode res = call(delete("/api/invoices").param("ids", a + "," + b + ",999999"), null, 200);
        assertThat(res.size()).isEqualTo(3);
        assertThat(res.get(0).get("deleted").asBoolean()).isTrue();
        assertThat(res.get(1).get("deleted").asBoolean()).isTrue();
        assertThat(res.get(2).get("deleted").asBoolean()).isFalse();
        call(get("/api/invoices/" + a), null, 404);
        call(get("/api/invoices/" + b), null, 404);
    }
}
