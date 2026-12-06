package com.poms.web.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** Monthly pro-rata invoices. */
public final class InvoiceDtos {
    private InvoiceDtos() {}

    /**
     * A PO with billable time in a month, against what is already invoiced for that month.
     * state: NOT_INVOICED, PARTLY (invoiced less than billable) or INVOICED.
     */
    public record PoBillingState(Long poId, String poNumber, Long projectId, String projectName, String poStatus, String currency,
                                 int people, BigDecimal billable, BigDecimal invoiced, String state) {}

    public record MonthBillingState(int year, int month, List<PoBillingState> pos, int notInvoiced, int partly) {}

    public record InvoiceRequest(@NotNull @Min(2000) @Max(2100) Integer year,
                                 @NotNull @Min(1) @Max(12) Integer month,
                                 Long projectId,
                                 String poNumber) {}

    /**
     * One billable row = one employee on one PO line item for the overlap of their
     * assignment with the billing month. Handover months produce two rows on the same line.
     */
    public record InvoiceLineDto(String poNumber, String projectName, String lineNumber, String lineDescription,
                                 String employeeId, String employeeName, LocalDate periodFrom, LocalDate periodTo,
                                 int activeDays, int totalDays, BigDecimal monthlyRate, BigDecimal amount,
                                 boolean proRated, String note, String currency,
                                 /* SERVICE = monthly pro-rata line, REWARD = one-time reward */
                                 String kind, Long rewardId,
                                 /* cost split on this row: null, ONE_OFF (one month) or ONGOING (a period) */
                                 String adjustment) {
        public static final String ONE_OFF = "ONE_OFF", ONGOING = "ONGOING";
        public InvoiceLineDto(String poNumber, String projectName, String lineNumber, String lineDescription,
                              String employeeId, String employeeName, LocalDate periodFrom, LocalDate periodTo,
                              int activeDays, int totalDays, BigDecimal monthlyRate, BigDecimal amount,
                              boolean proRated, String note, String currency, String kind, Long rewardId) {
            this(poNumber, projectName, lineNumber, lineDescription, employeeId, employeeName, periodFrom, periodTo,
                    activeDays, totalDays, monthlyRate, amount, proRated, note, currency, kind, rewardId, null);
        }
        public InvoiceLineDto(String poNumber, String projectName, String lineNumber, String lineDescription,
                              String employeeId, String employeeName, LocalDate periodFrom, LocalDate periodTo,
                              int activeDays, int totalDays, BigDecimal monthlyRate, BigDecimal amount,
                              boolean proRated, String note, String currency) {
            this(poNumber, projectName, lineNumber, lineDescription, employeeId, employeeName, periodFrom, periodTo,
                    activeDays, totalDays, monthlyRate, amount, proRated, note, currency, "SERVICE", null, null);
        }
        public InvoiceLineDto withNote(String newNote) {
            return new InvoiceLineDto(poNumber, projectName, lineNumber, lineDescription, employeeId, employeeName, periodFrom, periodTo,
                    activeDays, totalDays, monthlyRate, amount, proRated, newNote, currency, kind, rewardId, adjustment);
        }
        public boolean reward() { return "REWARD".equals(kind); }
    }

    public record PoSubtotal(String poNumber, String projectName, String currency, int lines, BigDecimal amount) {}

    public record InvoicePreview(int year, int month, LocalDate periodStart, LocalDate periodEnd, int totalDays,
                                 Long projectId, String projectName, String poNumber, String currency,
                                 List<InvoiceLineDto> lines, List<PoSubtotal> subtotals, BigDecimal total) {}

    public record InvoiceSummary(Long id, String invoiceNumber, int year, int month, String projectName,
                                 String poNumber, BigDecimal totalAmount, String currency, int lineCount,
                                 Instant issuedAt) {}

    public record IssuedInvoice(InvoiceSummary summary, InvoicePreview content) {}
}
