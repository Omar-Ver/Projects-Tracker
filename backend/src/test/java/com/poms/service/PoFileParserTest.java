package com.poms.service;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

class PoFileParserTest {

    private final PoFileParserService parser = new PoFileParserService();

    /** Shape of an Ariba / SAP Business Network PO saved as HTML (made-up values). */
    private static final String ARIBA = """
            <html><body><table>
            <tr><td class=poHeaderSectionTitleStyle>Purchase Order</td></tr>
            <tr><td><div>(New)</div><span>4500012345</span>
            <div><table><tr><td>Amount: </td><td>&nbsp;</td><td>1,500.00</td><td>&nbsp;EGP</td></tr></table></div></td></tr>
            <tr><td>Total Cost with Tax/ PO Value:</td><td>1,500.00 EGP</td></tr>
            <tr><td>Line Items</td></tr>
            <tr><td>Line #</td><td>No. Schedule Lines</td><td>Part # / Description</td><td>Type</td><td>Return</td><td>Qty (Unit)</td><td>Need By</td><td>Unit Price</td><td>Subtotal</td></tr>
            <tr><td>1</td><td>DEV_JR</td><td>Material</td><td>9<br>(EA)</td><td>1 Jun 2027</td><td>100.00 EGP</td><td>900.00 EGP</td></tr>
            <tr><td>Requester Name:</td><td>Test Requester</td><td>Requester Email:</td><td>requester@example.test</td></tr>
            <tr><td>Description:</td><td>Developer Junior</td><td>Auxiliary Part ID:</td></tr>
            <tr><td>2</td><td>QA_SR</td><td>Material</td><td>3<br>(EA)</td><td>1 Jun 2027</td><td>200.00 EGP</td><td>600.00 EGP</td></tr>
            <tr><td>Description:</td><td>QA Senior</td><td>Classification Code:</td></tr>
            </table></body></html>""";

    @Test
    void readsAribaHtmlAndAppliesInstructions() {
        var f = new MockMultipartFile("file", "po.htm", "text/html", ARIBA.getBytes(StandardCharsets.UTF_8));
        var r = parser.parse(f, "months 3\nstart 2026-04-01\nproject E-Shop");
        assertThat(r.poNumber()).isEqualTo("4500012345");
        assertThat(r.currency()).isEqualTo("EGP");
        assertThat(r.total()).isEqualByComparingTo("1500");
        assertThat(r.startDate()).isEqualTo(LocalDate.of(2026, 4, 1));
        assertThat(r.endDate()).isEqualTo(LocalDate.of(2026, 6, 30));
        assertThat(r.projectName()).isEqualTo("E-Shop");
        assertThat(r.spocEmail()).isEqualTo("requester@example.test");
        assertThat(r.lines()).hasSize(2);
        var l1 = r.lines().get(0);
        assertThat(l1.lineNumber()).isEqualTo("1");
        assertThat(l1.partNumber()).isEqualTo("DEV_JR");
        assertThat(l1.description()).isEqualTo("Developer Junior");
        assertThat(l1.qty()).isEqualByComparingTo("9");
        assertThat(l1.unitPrice()).isEqualByComparingTo("100");
        assertThat(l1.headcount()).isEqualByComparingTo("3");          // 9 units / 3 months
        assertThat(r.lines().get(1).headcount()).isEqualByComparingTo("1");
        assertThat(r.linesTotal()).isEqualByComparingTo("1500");
        assertThat(r.warnings()).isEmpty();
    }

    @Test
    void skipLinesPartNumberAndQtyAsHeadcount() {
        var f = new MockMultipartFile("file", "po.html", "text/html", ARIBA.getBytes(StandardCharsets.UTF_8));
        var r = parser.parse(f, "skip line 2; description = part; headcount = qty; nonsense here");
        assertThat(r.lines()).hasSize(1);
        assertThat(r.lines().get(0).description()).isEqualTo("DEV_JR");
        assertThat(r.lines().get(0).headcount()).isEqualByComparingTo("9");
        assertThat(r.warnings()).anyMatch(w -> w.contains("nonsense here"));
        assertThat(r.warnings()).anyMatch(w -> w.contains("no PO period"));
    }

    @Test
    void readsCsvLineList() {
        String csv = "PO Number: 7700001111,,,\nLine,Description,Qty,Unit price,Subtotal\n10,Analyst,18,1000,18000\n20,\"Tester, senior\",6,2000.50,12003\n";
        var r = parser.parse(new MockMultipartFile("file", "lines.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8)), "months 6");
        assertThat(r.poNumber()).isEqualTo("7700001111");
        assertThat(r.lines()).hasSize(2);
        assertThat(r.lines().get(1).description()).isEqualTo("Tester, senior");
        assertThat(r.lines().get(0).headcount()).isEqualByComparingTo("3");
        assertThat(r.lines().get(1).unitPrice()).isEqualByComparingTo(new BigDecimal("2000.50"));
    }
}
