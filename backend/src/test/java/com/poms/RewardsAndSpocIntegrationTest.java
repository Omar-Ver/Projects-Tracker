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
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** One-time rewards on the invoice, and Project SPOC on POs (demo data). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-rewards-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class RewardsAndSpocIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        if (!users.existsByUsername("qa-rewards")) {
            AppUser a = new AppUser("qa-rewards", "QA", encoder.encode("qa-pass-123"), UserRole.ADMIN);
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity())
                .defaultRequest(get("/").with(csrf()).with(user("qa-rewards").authorities(
                        new SimpleGrantedAuthority("PERM_EMPLOYEES"), new SimpleGrantedAuthority("PERM_PO_EDIT"), new SimpleGrantedAuthority("PERM_PO_LINES"), new SimpleGrantedAuthority("PERM_PO_PRICES"), new SimpleGrantedAuthority("PERM_POSITIONS"), new SimpleGrantedAuthority("PERM_POSITION_PO"), new SimpleGrantedAuthority("PERM_SPOC_DIRECTORY"),
                        new SimpleGrantedAuthority("PERM_INVOICES"), new SimpleGrantedAuthority("PERM_DELETE")))).build();
    }

    private JsonNode fetch(String url) throws Exception {
        return json.readTree(mvc.perform(get(url)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private JsonNode send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder req, Object body, int expected) throws Exception {
        String s = mvc.perform(req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return s.isEmpty() ? null : json.readTree(s);
    }

    @Test
    void rewardIsBilledOnceOnItsMonthAndProtectedOnceInvoiced() throws Exception {
        // someone currently on a PO
        JsonNode emp = null;
        for (JsonNode e : fetch("/api/employees?status=HIRED"))
            if (!e.get("currentPoNumber").isNull()) { emp = fetch("/api/employees/" + e.get("id").asLong()); break; }
        assertThat(emp).isNotNull();
        long pk = emp.get("id").asLong();
        JsonNode cur = emp.get("currentAssignment");
        YearMonth month = YearMonth.from(LocalDate.parse(cur.get("startDate").asText()).isAfter(LocalDate.now())
                ? LocalDate.parse(cur.get("startDate").asText()) : LocalDate.now());
        String po = cur.get("poNumber").asText();

        JsonNode before = fetch("/api/invoices/preview?year=" + month.getYear() + "&month=" + month.getMonthValue() + "&poNumber=" + po);
        BigDecimal totalBefore = before.get("total").decimalValue();

        // invalid month (outside the PO period) is refused
        send(post("/api/employees/" + pk + "/rewards"), Map.of("amount", 100, "month", "1999-01", "lineItemId", cur.get("lineItemId").asLong()), 422);

        JsonNode r = send(post("/api/employees/" + pk + "/rewards"), Map.of("amount", 5000, "month", month.toString(),
                "lineItemId", cur.get("lineItemId").asLong(), "reference", "APR-77", "note", "Q4 performance"), 201);
        assertThat(r.get("poNumber").asText()).isEqualTo(po);
        assertThat(r.get("invoicedOn").size()).isZero();

        // the pop-up's month total counts the reward on top of the line billing
        JsonNode t = fetch("/api/employees/" + pk + "/rewards/month-total?month=" + month);
        assertThat(t.get("rewards").decimalValue()).isEqualByComparingTo("5000");
        assertThat(t.get("billing").decimalValue()).isPositive();

        // after the PO ended: asked first (409), then added on "yes" with a note saying so
        Map<String, Object> late = new java.util.HashMap<>(Map.of("amount", 250, "month", "2099-01", "lineItemId", cur.get("lineItemId").asLong(), "note", "Late bonus"));
        JsonNode ask = send(post("/api/employees/" + pk + "/rewards"), late, 409);
        assertThat(ask.get("fieldErrors").get("afterPoEnd").asText()).contains(po);
        late.put("afterPoEnd", true);
        JsonNode lateReward = send(post("/api/employees/" + pk + "/rewards"), late, 201);
        assertThat(lateReward.get("note").asText()).startsWith("Late bonus | ").contains("Added after the PO end");
        mvc.perform(delete("/api/employees/" + pk + "/rewards/" + lateReward.get("id").asLong())).andExpect(status().isNoContent());

        JsonNode after = fetch("/api/invoices/preview?year=" + month.getYear() + "&month=" + month.getMonthValue() + "&poNumber=" + po);
        assertThat(after.get("total").decimalValue()).isEqualByComparingTo(totalBefore.add(new BigDecimal("5000")));
        JsonNode line = null;
        for (JsonNode l : after.get("lines")) if ("REWARD".equals(l.get("kind").asText())) line = l;
        assertThat(line).isNotNull();
        assertThat(line.get("amount").decimalValue()).isEqualByComparingTo("5000");
        assertThat(line.get("employeeId").asText()).isEqualTo(emp.get("employeeId").asText());
        assertThat(line.get("note").asText()).contains("One-time reward").contains("APR-77").contains("Q4 performance");
        assertThat(line.get("proRated").asBoolean()).isFalse();

        // only on its own month
        YearMonth next = month.plusMonths(1);
        JsonNode nextMonth = fetch("/api/invoices/preview?year=" + next.getYear() + "&month=" + next.getMonthValue() + "&poNumber=" + po);
        assertThat(nextMonth.get("lines").toString()).doesNotContain("REWARD\"");

        // the Rewards page lists it; PDF shows it
        assertThat(fetch("/api/rewards").toString()).contains("APR-77");
        byte[] pdf = mvc.perform(get("/api/invoices/preview/export").param("year", String.valueOf(month.getYear()))
                .param("month", String.valueOf(month.getMonthValue())).param("poNumber", po).param("format", "pdf"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (var doc = org.apache.pdfbox.Loader.loadPDF(pdf)) {
            assertThat(new org.apache.pdfbox.text.PDFTextStripper().getText(doc)).contains("One-time reward");
        }

        // billing sheet: the reward row is highlighted, its Position is the PO line item, and a key explains the colour
        byte[] sheet = mvc.perform(get("/api/invoices/preview/export").param("year", String.valueOf(month.getYear()))
                .param("month", String.valueOf(month.getMonthValue())).param("poNumber", po).param("format", "sheet"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
        try (var wb = new org.apache.poi.xssf.usermodel.XSSFWorkbook(new java.io.ByteArrayInputStream(sheet))) {
            var sh = wb.getSheetAt(0);
            org.apache.poi.ss.usermodel.Row rewardRow = null;
            boolean keyed = false;
            for (var row : sh) {
                var amount = row.getCell(9);
                if (row.getRowNum() > 4 && amount != null && amount.getCellType() == org.apache.poi.ss.usermodel.CellType.NUMERIC
                        && amount.getNumericCellValue() == 5000 && row.getCell(7) != null && row.getCell(7).getCellType() == org.apache.poi.ss.usermodel.CellType.BLANK) rewardRow = row;
                if (row.getCell(1) != null && row.getCell(1).toString().startsWith("One-time reward")) keyed = true;
            }
            assertThat(rewardRow).isNotNull();
            assertThat(rewardRow.getCell(5).getStringCellValue()).isEqualTo(line.get("lineDescription").asText());
            // net monthly pay = the line item's own price; the reward is only the amount for the period
            double linePrice = 0;
            for (JsonNode l : after.get("lines"))
                if (!"REWARD".equals(l.get("kind").asText()) && l.get("lineNumber").asText().equals(line.get("lineNumber").asText())) linePrice = l.get("monthlyRate").asDouble();
            if (linePrice > 0) assertThat(rewardRow.getCell(8).getNumericCellValue()).isEqualTo(linePrice);
            assertThat(rewardRow.getCell(8).getCellType()).isEqualTo(org.apache.poi.ss.usermodel.CellType.NUMERIC);
            assertThat(rewardRow.getCell(9).getNumericCellValue()).isEqualTo(5000);
            var fill = ((org.apache.poi.xssf.usermodel.XSSFCellStyle) rewardRow.getCell(2).getCellStyle()).getFillForegroundXSSFColor();
            assertThat(fill.getRGB()).containsExactly(0xFF, 0xF2, 0x99);
            assertThat(keyed).isTrue();
        }

        // issued -> stored as a reward line, and the reward can no longer be deleted
        JsonNode inv = send(post("/api/invoices"), Map.of("year", month.getYear(), "month", month.getMonthValue(), "poNumber", po), 201);
        long invId = inv.get("summary").get("id").asLong();
        JsonNode issued = fetch("/api/invoices/" + invId);
        assertThat(issued.get("content").get("lines").toString()).contains("\"kind\":\"REWARD\"").contains("APR-77");
        assertThat(fetch("/api/employees/" + pk + "/rewards").get(0).get("invoicedOn").get(0).asText())
                .isEqualTo(inv.get("summary").get("invoiceNumber").asText());
        mvc.perform(delete("/api/employees/" + pk + "/rewards/" + r.get("id").asLong())).andExpect(status().is(422));

        // after voiding the invoice it can be removed
        mvc.perform(delete("/api/invoices/" + invId)).andExpect(status().isNoContent());
        mvc.perform(delete("/api/employees/" + pk + "/rewards/" + r.get("id").asLong())).andExpect(status().isNoContent());
        assertThat(fetch("/api/employees/" + pk + "/rewards").size()).isZero();
    }

    @Test
    void spocIsSetOnPosAndFiltersTheDashboard() throws Exception {
        JsonNode pos = fetch("/api/purchase-orders");
        assertThat(pos.size()).isGreaterThanOrEqualTo(2);
        long a = pos.get(0).get("id").asLong(), b = pos.get(1).get("id").asLong();
        String aNo = pos.get(0).get("poNumber").asText(), bNo = pos.get(1).get("poNumber").asText();

        JsonNode set = send(put("/api/purchase-orders/spoc"), Map.of("poIds", List.of(a, b), "spocName", "  Mostafa   Abotalb ",
                "spocEmail", "mostafa@example.test"), 200);
        assertThat(set.get(0).get("spocName").asText()).isEqualTo("Mostafa Abotalb");

        JsonNode filtered = json.readTree(mvc.perform(get("/api/dashboard").param("spoc", "Mostafa Abotalb")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(filtered.get("totals").get("poCount").asInt()).isEqualTo(2);
        assertThat(filtered.toString()).contains(aNo).contains(bNo).contains("\"spocName\":\"Mostafa Abotalb\"");
        JsonNode none = fetch("/api/dashboard?spoc=none");
        assertThat(none.toString()).doesNotContain("\"poNumber\":\"" + aNo + "\"");

        // editing the PO header keeps / changes the SPOC and records it in the history
        JsonNode po = fetch("/api/purchase-orders/" + a);
        send(put("/api/purchase-orders/" + a), Map.of("poNumber", po.get("poNumber").asText(), "projectId", po.get("projectId").asLong(),
                "startDate", po.get("startDate").asText(), "endDate", po.get("endDate").asText(), "currency", po.get("currency").asText(),
                "spocName", "Sara Nabil"), 200);
        assertThat(fetch("/api/purchase-orders/" + a).get("spocName").asText()).isEqualTo("Sara Nabil");
        assertThat(fetch("/api/history?type=PurchaseOrder&id=" + a).toString()).contains("SPOC Mostafa Abotalb → Sara Nabil");

        // a new PO can be created with a SPOC
        JsonNode created = send(post("/api/purchase-orders"), Map.of("poNumber", "PO-SPOC-1", "projectId", po.get("projectId").asLong(),
                "startDate", "2026-01-01", "endDate", "2026-12-31", "currency", "USD", "spocName", "Mostafa Abotalb",
                "lineItems", List.of(Map.of("lineNumber", "10", "description", "Dev", "monthlyRate", 1000, "headcount", 1))), 201);
        assertThat(created.get("spocName").asText()).isEqualTo("Mostafa Abotalb");
        send(put("/api/purchase-orders/spoc"), Map.of("poIds", List.of(created.get("id").asLong()), "spocEmail", "not-an-email"), 400);
    }
}
