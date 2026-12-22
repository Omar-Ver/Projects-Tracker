package com.poms.web.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

/** Monthly pro-rata invoices. */
public final class InvoiceDtos {
    private InvoiceDtos() {}

    /**
     * A PO with billable time in a month, against what is already invoiced for that month.
     * state: NOT_INVOICED, PARTLY (invoiced less than billable) or INVOICED.
     */
    public record PoBillingState(Long poId, String poNumber, Long projectId, String projectName, String poStatus, String currency,
                                 int people, BigDecimal billable, BigDecimal invoiced, String state,
                                 /* how many things to check before invoicing it (see PoIssue) */
                                 int issues) {}

    public record MonthBillingState(int year, int month, List<PoBillingState> pos, int notInvoiced, int partly,
                                    /* projects with people working without a PO that month */ List<Long> waitingProjectIds) {}

    public record InvoiceRequest(@NotNull @Min(2000) @Max(2100) Integer year,
                                 @NotNull @Min(1) @Max(12) Integer month,
                                 Long projectId,
                                 String poNumber,
                                 /* several at once (any of them); used together with projectId / poNumber when both are given */
                                 List<Long> projectIds,
                                 List<String> poNumbers,
                                 /* the SPOC of the PO (or of the project when the PO has none) */
                                 List<String> spocs) {

        /** Every project asked for (projectId and projectIds together); empty = all. */
        public Set<Long> projectSet() {
            Set<Long> s = new HashSet<>();
            if (projectId != null) s.add(projectId);
            if (projectIds != null) projectIds.stream().filter(Objects::nonNull).forEach(s::add);
            return s;
        }

        /** Every PO asked for, upper case; empty = all. */
        public Set<String> poSet() { return upper(poNumber == null ? poNumbers : concat(poNumbers, poNumber)); }

        /** Every SPOC asked for, upper case; empty = all. */
        public Set<String> spocSet() { return upper(spocs); }

        private static List<String> concat(List<String> list, String one) {
            List<String> out = new ArrayList<>(list == null ? List.of() : list);
            out.add(one);
            return out;
        }

        private static Set<String> upper(List<String> list) {
            Set<String> s = new HashSet<>();
            if (list != null) list.stream().filter(x -> x != null && !x.isBlank()).forEach(x -> s.add(x.trim().toUpperCase(Locale.ROOT)));
            return s;
        }
    }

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
                                 List<InvoiceLineDto> lines, List<PoSubtotal> subtotals, BigDecimal total,
                                 /* amounts left out: people billed above their line item's price with no split for the rest */
                                 List<ActionNeeded> actions,
                                 /* things to check before issuing, per PO (a line over its budget, a PO closed, already invoiced, ...) */
                                 List<PoIssue> issues,
                                 /* people working without a PO yet: for information, never part of the lines, the total or an issued invoice */
                                 List<WaitingLine> waiting) {
        public InvoicePreview(int year, int month, LocalDate periodStart, LocalDate periodEnd, int totalDays, Long projectId,
                              String projectName, String poNumber, String currency, List<InvoiceLineDto> lines,
                              List<PoSubtotal> subtotals, BigDecimal total) {
            this(year, month, periodStart, periodEnd, totalDays, projectId, projectName, poNumber, currency, lines, subtotals, total, List.of(), List.of(), List.of());
        }
        public InvoicePreview withActions(List<ActionNeeded> a) {
            return new InvoicePreview(year, month, periodStart, periodEnd, totalDays, projectId, projectName, poNumber, currency, lines, subtotals, total, a, issues, waiting);
        }
        public InvoicePreview withIssues(List<PoIssue> i) {
            return new InvoicePreview(year, month, periodStart, periodEnd, totalDays, projectId, projectName, poNumber, currency, lines, subtotals, total, actions, i, waiting);
        }
        public InvoicePreview withWaiting(List<WaitingLine> w) {
            return new InvoicePreview(year, month, periodStart, periodEnd, totalDays, projectId, projectName, poNumber, currency, lines, subtotals, total, actions, issues, w);
        }
    }

    /**
     * Someone working in the month without a PO: what it is worth at their temporary unit price (monthlyRate and the amounts
     * are null until one is set). Days before a PO started stay listed in later months too (activeDays 0) until a PO covers them. since / soFar: when they started without a PO, and the total from then to this period's end.
     */
    public record WaitingLine(Long vacancyId, Long employeePk, String employeeId, String employeeName, String role, Long projectId, String projectName,
                              LocalDate periodFrom, LocalDate periodTo, int activeDays, int totalDays, BigDecimal monthlyRate, BigDecimal amount,
                              LocalDate since, BigDecimal soFar, String currency,
                              /* set once they are on a PO that starts later: the last day it doesn't cover */ LocalDate uncoveredUntil,
                              /* still on a PO that ended, and nobody confirmed yet how to go on: that PO and its end (vacancyId is null) */
                              String poNumber, LocalDate poEnded) {}

    /**
     * Someone whose price is above their PO line item's: the line bills only its own price, the rest (missingAmount for
     * this period) is not on the invoice until it is split onto another PO line from their profile.
     */
    public record ActionNeeded(Long employeePk, String employeeId, String employeeName, String poNumber, String lineNumber,
                               BigDecimal unitPrice, BigDecimal linePrice, BigDecimal missingAmount, String currency,
                               LocalDate periodFrom, LocalDate periodTo) {}

    /**
     * Something unusual on a PO of the draft, shown before issuing. lineNumber is null when it is about the whole PO.
     * severity: HIGH (likely wrong: over budget, closed PO, billed twice) or MEDIUM (worth a look).
     */
    public record PoIssue(String poNumber, String lineNumber, String kind, String severity, String message) {}

    public record InvoiceSummary(Long id, String invoiceNumber, int year, int month, String projectName,
                                 String poNumber, BigDecimal totalAmount, String currency, int lineCount,
                                 Instant issuedAt,
                                 /* the project it was issued for (null = several), and what it bills on each of its POs */
                                 Long projectId, List<InvoicedPo> pos) {}

    public record InvoicedPo(String poNumber, BigDecimal amount) {}

    public record IssuedInvoice(InvoiceSummary summary, InvoicePreview content) {}
}
