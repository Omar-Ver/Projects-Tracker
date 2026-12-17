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

import java.math.BigDecimal;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** A person's unit price billed across several PO lines for a month or a period: invoices, PO usage and history follow. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-split-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class CostSplitIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = as("qa-split", UserRole.ADMIN, null);
    }

    private MockMvc as(String username, UserRole role, Set<Permission> perms) {
        if (!users.existsByUsername(username)) {
            AppUser u = new AppUser(username, "QA", encoder.encode("qa-pass-123"), role);
            if (perms != null) u.setPermissionSet(EnumSet.copyOf(perms));
            u.setMustChangePassword(false);
            users.save(u);
        }
        return MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user(username))).build();
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode send(MockMvc m, MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        String s = m.perform(req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    private JsonNode send(MockHttpServletRequestBuilder req, Object body, int expected) throws Exception { return send(mvc, req, body, expected); }

    private JsonNode po(String number, long projectId, int rate) throws Exception {
        return send(post("/api/purchase-orders"), Map.of("poNumber", number, "projectId", projectId,
                "startDate", "2026-01-01", "endDate", "2027-12-31", "currency", "EGP",
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev " + number, "monthlyRate", rate, "headcount", 2))), 201);
    }

    /** The person's invoice rows for a month on one PO. */
    private List<JsonNode> rows(int month, String poNumber, String code) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        for (JsonNode l : fetch("/api/invoices/preview?year=2026&month=" + month + "&poNumber=" + poNumber).get("lines"))
            if (l.get("employeeId").asText().equals(code)) out.add(l);
        return out;
    }

    private static Map<String, Object> share(long line, int amount) { return Map.of("lineItemId", line, "amount", amount); }

    @Test
    void theUnitPriceIsBilledAcrossLinesForTheChosenMonthsOnly() throws Exception {
        long projectId = fetch("/api/projects").get(0).get("id").asLong();
        long lineA = po("PO-SPLIT-A", projectId, 10000).get("lineItems").get(0).get("id").asLong();
        JsonNode b = po("PO-SPLIT-B", projectId, 8000);
        long poB = b.get("id").asLong(), lineB = b.get("lineItems").get(0).get("id").asLong();
        JsonNode person = send(post("/api/employees"), Map.of("autoGenerateId", true, "fullName", "Split Person", "email", "split.person@split.test",
                "phone", "+201230009991", "role", "Dev", "hireDate", "2026-03-01", "lineItemId", lineA), 201);
        long pk = person.get("id").asLong();
        String code = person.get("employeeId").asText();
        String base = "/api/employees/" + pk + "/cost-splits";

        // the form offers the person's own line first and the other PO
        JsonNode options = fetch(base + "/options");
        assertThat(options.get("unitPrice").decimalValue()).isEqualByComparingTo("10000");
        assertThat(options.get("lines").get(0).get("ownLine").asBoolean()).isTrue();
        assertThat(options.get("lines").toString()).contains("PO-SPLIT-B");

        // refused: shares that don't add up to the unit price, only the own line, months before they joined
        send(post(base), Map.of("fromMonth", "2026-05", "toMonth", "2026-06", "shares", List.of(share(lineA, 6000), share(lineB, 3000))), 422);
        send(post(base), Map.of("fromMonth", "2026-05", "toMonth", "2026-06", "shares", List.of(share(lineA, 10000))), 422);
        send(post(base), Map.of("fromMonth", "2026-01", "toMonth", "2026-06", "shares", List.of(share(lineA, 6000), share(lineB, 4000))), 422);
        // without "Split cost across PO lines": forbidden, even with every employee permission
        send(as("qa-no-split", UserRole.CUSTOM, EnumSet.of(Permission.SEE_EMPLOYEES, Permission.EDIT_NAME_ID, Permission.EDIT_CONTACTS, Permission.EDIT_HR, Permission.EDIT_SKILLS, Permission.EDIT_SALARY, Permission.EDIT_BUDGET, Permission.BULK_EDIT, Permission.EMPLOYEE_FILES, Permission.PAST_PO_WORK, Permission.REWARDS_EDIT, Permission.EMPLOYEES_MOVE)),
                post(base), Map.of("fromMonth", "2026-05", "toMonth", "2026-06", "shares", List.of(share(lineA, 6000), share(lineB, 4000))), 403);

        // May and June: 6,000 stays on PO-A, 4,000 goes to PO-B
        JsonNode split = send(post(base), Map.of("fromMonth", "2026-05", "toMonth", "2026-06", "note", "Helping team B",
                "shares", List.of(share(lineA, 6000), share(lineB, 4000))), 201);
        assertThat(split.get("shares").get(0).get("percent").asDouble()).isEqualTo(60.0);
        assertThat(split.get("shares").get(1).get("amount").decimalValue()).isEqualByComparingTo("4000");
        // a second split over the same months is refused
        send(post(base), Map.of("fromMonth", "2026-06", "toMonth", "2026-07", "shares", List.of(share(lineA, 5000), share(lineB, 5000))), 409);

        // invoices: May is split between the two POs, the total is still the unit price; July is back on PO-A in full
        List<JsonNode> mayA = rows(5, "PO-SPLIT-A", code), mayB = rows(5, "PO-SPLIT-B", code);
        assertThat(mayA).hasSize(1);
        assertThat(mayA.get(0).get("amount").decimalValue()).isEqualByComparingTo("6000");
        assertThat(mayB).hasSize(1);
        assertThat(mayB.get(0).get("amount").decimalValue()).isEqualByComparingTo("4000");
        assertThat(mayB.get(0).get("note").asText()).contains("Cost split").contains("40%");
        // "Net Monthly Pay" is always the row's own PO line item price; the amount is what the row bills; a period split is an ongoing adjustment
        assertThat(mayB.get(0).get("monthlyRate").decimalValue()).isEqualByComparingTo("8000");
        assertThat(mayB.get(0).get("adjustment").asText()).isEqualTo("ONGOING");
        assertThat(mayA.get(0).get("adjustment").asText()).isEqualTo("ONGOING");
        assertThat(rows(4, "PO-SPLIT-A", code).get(0).get("adjustment").isNull()).isTrue();
        // the billing sheet colours the adjusted rows and adds a key
        byte[] xlsx = mvc.perform(get("/api/invoices/preview/export?year=2026&month=5&poNumber=PO-SPLIT-B&format=sheet"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (org.apache.poi.xssf.usermodel.XSSFWorkbook wb = new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(xlsx))) {
            org.apache.poi.ss.usermodel.Sheet s = wb.getSheetAt(0);
            org.apache.poi.ss.usermodel.Row row = s.getRow(5);
            assertThat(row.getCell(8).getNumericCellValue()).isEqualTo(8000.0);
            assertThat(row.getCell(9).getNumericCellValue()).isEqualTo(4000.0);
            org.apache.poi.xssf.usermodel.XSSFColor fill = (org.apache.poi.xssf.usermodel.XSSFColor) row.getCell(2).getCellStyle().getFillForegroundColorColor();
            assertThat(fill.getRGB()).containsExactly((byte) 0xE4, (byte) 0xDF, (byte) 0xEC);
            StringBuilder all = new StringBuilder();
            s.forEach(rw -> rw.forEach(c -> { if (c.getCellType() == org.apache.poi.ss.usermodel.CellType.STRING) all.append(c.getStringCellValue()).append('|'); }));
            assertThat(all.toString()).contains("Ongoing adjustment");
        }
        assertThat(rows(7, "PO-SPLIT-A", code).get(0).get("amount").decimalValue()).isEqualByComparingTo("10000");
        assertThat(rows(7, "PO-SPLIT-B", code)).isEmpty();
        assertThat(rows(4, "PO-SPLIT-A", code).get(0).get("amount").decimalValue()).isEqualByComparingTo("10000");

        // history on the person and on both POs
        assertThat(fetch("/api/history?type=Employee&id=" + pk).toString()).contains("COST_SPLIT_ADDED").contains("Helping team B");

        // once May is invoiced on PO-B it can't be cancelled, but it can end after May
        send(post("/api/invoices"), Map.of("year", 2026, "month", 5, "poNumber", "PO-SPLIT-B"), 201);
        send(post(base + "/" + split.get("id").asLong() + "/cancel"), Map.of("reason", "Not needed"), 422);
        send(put(base + "/" + split.get("id").asLong() + "/stop"), Map.of("lastMonth", "2026-05"), 200);
        assertThat(rows(6, "PO-SPLIT-B", code)).isEmpty();
        assertThat(rows(6, "PO-SPLIT-A", code).get(0).get("amount").decimalValue()).isEqualByComparingTo("10000");

        // PO-B's usage shows the 4,000 it carried, and PO-B can't be deleted while it carries a share
        JsonNode useB = fetch("/api/purchase-orders/" + poB + "/consumption");
        BigDecimal consumedB = useB.get("lines").get(0).get("consumed").decimalValue().add(useB.get("lines").get(0).get("planned").decimalValue());
        assertThat(consumedB).isEqualByComparingTo("4000");
        assertThat(useB.get("people").toString()).contains("Split Person").contains("cost split");
        send(delete("/api/purchase-orders/" + poB), Map.of(), 422);
        assertThat(fetch("/api/history?type=PurchaseOrder&id=" + poB).toString()).contains("COST_SPLIT_ADDED").contains("COST_SPLIT_SHORTENED");

        // a one-month split in September can be cancelled (with a reason) since nothing is invoiced
        JsonNode sept = send(post(base), Map.of("fromMonth", "2026-09", "toMonth", "2026-09", "shares", List.of(share(lineA, 2500), share(lineB, 7500))), 201);
        assertThat(sept.get("oneMonth").asBoolean()).isTrue();
        assertThat(rows(9, "PO-SPLIT-B", code).get(0).get("amount").decimalValue()).isEqualByComparingTo("7500");
        assertThat(rows(9, "PO-SPLIT-B", code).get(0).get("adjustment").asText()).isEqualTo("ONE_OFF");
        send(post(base + "/" + sept.get("id").asLong() + "/cancel"), Map.of("reason", " "), 400);
        JsonNode cancelled = send(post(base + "/" + sept.get("id").asLong() + "/cancel"), Map.of("reason", "Client said no"), 200);
        assertThat(cancelled.get("status").asText()).isEqualTo("CANCELLED");
        assertThat(rows(9, "PO-SPLIT-B", code)).isEmpty();
        assertThat(fetch(base)).hasSize(2);
    }
}
