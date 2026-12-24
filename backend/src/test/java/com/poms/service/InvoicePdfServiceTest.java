package com.poms.service;

import com.poms.repository.ProjectRepository;
import com.poms.repository.PurchaseOrderRepository;
import com.poms.web.dto.InvoiceDtos.InvoiceLineDto;
import com.poms.web.dto.InvoiceDtos.InvoicePreview;
import com.poms.web.dto.InvoiceDtos.PoSubtotal;
import com.poms.web.dto.SettingsDtos.SettingsDto;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** The invoice PDF's page: what it says, and that nothing is lost or cut when an invoice is long or awkward. */
class InvoicePdfServiceTest {

    private static InvoiceLineDto line(String po, String id, String name, int from, int to, String kind, String adjustment, String note, String currency) {
        LocalDate m = LocalDate.of(2026, 12, 1);
        return new InvoiceLineDto(po, "Market Place", "10", "SENIOR_FRONTEND_DEVELOPER_CASH_COLLECTION_JR", id, name, m.withDayOfMonth(from), m.withDayOfMonth(to),
                to - from + 1, 31, new BigDecimal("31000"), new BigDecimal(1000 * (to - from + 1)), to - from < 30, note, currency, kind, null, adjustment);
    }

    static byte[] render(List<InvoiceLineDto> lines, String currency, String number) {
        SettingsService settings = mock(SettingsService.class);
        when(settings.get()).thenReturn(new SettingsDto("Advansys ESC", "12 Example Street\nCairo", null, null, "EGP", "en-US", "EMP-", "INV-",
                "Thank you", false, false, List.of(), List.of(), null, true, 14, 7, "09:00"));
        ProjectRepository projects = mock(ProjectRepository.class);
        when(projects.findAll()).thenReturn(List.of(new com.poms.domain.Project("Market Place", "Vodafone Egypt", null)));
        PurchaseOrderRepository orders = mock(PurchaseOrderRepository.class);
        Map<String, PoSubtotal> subs = new LinkedHashMap<>();
        BigDecimal total = BigDecimal.ZERO;
        for (InvoiceLineDto l : lines) {
            subs.merge(l.poNumber(), new PoSubtotal(l.poNumber(), l.projectName(), l.currency(), 1, l.amount()),
                    (a, b) -> new PoSubtotal(a.poNumber(), a.projectName(), a.currency(), a.lines() + 1, a.amount().add(b.amount())));
            total = total.add(l.amount());
        }
        InvoicePreview p = new InvoicePreview(2026, 12, LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31), 31, null, null, null, currency, lines,
                new ArrayList<>(subs.values()), total);
        return new InvoicePdfService(settings, projects, orders).render(p, number, number == null ? null : Instant.parse("2026-12-31T10:00:00Z"));
    }

    static List<InvoiceLineDto> awkward() {
        return List.of(line("1600000001", "EMP-1", "Moved Between Orders", 1, 10, "SERVICE", null, null, "EGP"),
                line("1600000001", "EMP-2", "Abdelrahman Mohamed Abdelmoneim Elsharkawy-Montgomery", 1, 31, "SERVICE", "ONE_OFF", "Charged above the line's price for one month", "EGP"),
                line("1600000001", "EMP-3", "Ongoing Person", 1, 31, "SERVICE", "ONGOING", null, "EGP"),
                line("PO-2026-002", "EMP-1", "Moved Between Orders", 11, 31, "SERVICE", null, null, "EGP"),
                line("PO-2026-002", "EMP-4", "Joined Late", 20, 31, "SERVICE", null, "Joined on 20 Dec 2026", "EGP"),
                line("PO-2026-002", "EMP-4", "Joined Late", 1, 5, "REWARD", null, "One-time reward, ref. APR-77", "EGP"),
                line("PO-2026-002", null, "Test devices", 1, 31, "CHARGE", null, null, "EGP"));
    }

    static List<InvoiceLineDto> many() {
        List<InvoiceLineDto> lines = new ArrayList<>();
        for (int i = 1; i <= 58; i++) lines.add(line("16000000" + (i <= 40 ? "01" : "02"), "EMP-" + i, "Person Number " + i + ".", i % 5 == 0 ? 11 : 1, 31, "SERVICE", null, null, "EGP"));
        return lines;
    }

    static String text(byte[] pdf) throws Exception {
        try (var doc = Loader.loadPDF(pdf)) { return new PDFTextStripper().getText(doc).replaceAll("\\s+", " "); }
    }

    @Test
    void saysTheSameAsTheInvoiceOnScreen() throws Exception {
        String t = text(render(awkward(), "EGP", "INV-2026-0042"));
        assertThat(t).contains("Invoice INV-2026-0042", "December 2026", "Issued 31 Dec 2026", "Billed to Vodafone Egypt", "EGP 141,000.00",
                "PO 1600000001", "10 of 31 days", "01 Dec to 10 Dec", "Full month", "One-off adjustment", "Ongoing adjustment", "One-time reward",
                "No candidate", "Joined on 20 Dec 2026", "Thank you", "Page 1 of").doesNotContain("PO PO-2026-002", "null");
        // two part-month lines that cover the month are one full month
        assertThat(InvoicePdfService.Headcount.of(awkward())).isEqualTo(new InvoicePdfService.Headcount(4, 3, 1));
    }

    @Test
    void aLongInvoiceKeepsEveryLineAndRepeatsThePoOnEachPage() throws Exception {
        String t = text(render(many(), "EGP", null));
        assertThat(t).contains("Invoice (draft)", "PO 1600000001 (continued)", "PO 1600000002");
        for (int i = 1; i <= 58; i++) assertThat(t).contains("Person Number " + i + ".");
    }

    @Test
    void theTotalNeverStandsAloneOnAPage() throws Exception {
        for (int n = 1; n <= 40; n++) {
            try (var doc = Loader.loadPDF(render(many().subList(0, n), "EGP", null))) {
                PDFTextStripper last = new PDFTextStripper();
                last.setStartPage(doc.getNumberOfPages());
                assertThat(last.getText(doc)).as(n + " lines").contains("Person Number " + n + ".", "Total");
            }
        }
    }

    @Test
    void severalCurrenciesNameTheirCurrencyOnEveryAmount() throws Exception {
        String t = text(render(List.of(line("A1", "EMP-1", "One", 1, 31, "SERVICE", null, null, "EGP"),
                line("B1", "EMP-2", "Two", 1, 31, "SERVICE", null, null, "USD")), "MIXED", null));
        assertThat(t).contains("EGP 31,000.00", "USD 31,000.00").doesNotContain("MIXED");
        assertThat(text(render(List.of(), "EGP", null))).contains("Nothing billable");
    }
}
