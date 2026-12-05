package com.poms.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;

/**
 * Pro-rata billing maths, shared by the invoice generator and the dashboard budget figures.
 *
 * <pre>Pro-Rata Amount = (Monthly Line Item Rate / Calendar Days in Month) * Billable Active Days</pre>
 *
 * Both range ends are inclusive (the Last Working Day is billable).
 */
public final class ProRata {
    private ProRata() {}

    /** Billable window inside one month, or null when the person was not active in that month. */
    public record Window(LocalDate from, LocalDate to, int activeDays, int totalDays) {
        public boolean fullMonth() { return activeDays == totalDays; }
    }

    /**
     * @param activeFrom first billable day (hire date / assignment start); required
     * @param activeTo   last billable day (LWD / assignment end), or null if open-ended
     */
    public static Window window(YearMonth month, LocalDate activeFrom, LocalDate activeTo) {
        LocalDate monthStart = month.atDay(1);
        LocalDate monthEnd = month.atEndOfMonth();
        LocalDate from = activeFrom.isAfter(monthStart) ? activeFrom : monthStart;
        LocalDate to = (activeTo == null || activeTo.isAfter(monthEnd)) ? monthEnd : activeTo;
        if (to.isBefore(from)) return null;
        int days = (int) ChronoUnit.DAYS.between(from, to) + 1;
        return new Window(from, to, days, month.lengthOfMonth());
    }

    public static BigDecimal amount(BigDecimal monthlyRate, int activeDays, int totalDays) {
        if (activeDays == totalDays) return monthlyRate.setScale(2, RoundingMode.HALF_UP);
        return monthlyRate.multiply(BigDecimal.valueOf(activeDays))
                .divide(BigDecimal.valueOf(totalDays), 2, RoundingMode.HALF_UP);
    }

    /** Total pro-rata cost of a rate across an arbitrary inclusive date range (month by month). */
    public static BigDecimal amountBetween(BigDecimal monthlyRate, LocalDate from, LocalDate to) {
        if (from == null || to == null || to.isBefore(from)) return BigDecimal.ZERO.setScale(2);
        BigDecimal sum = BigDecimal.ZERO.setScale(2);
        YearMonth cursor = YearMonth.from(from);
        YearMonth last = YearMonth.from(to);
        while (!cursor.isAfter(last)) {
            Window w = window(cursor, from, to);
            if (w != null) sum = sum.add(amount(monthlyRate, w.activeDays(), w.totalDays()));
            cursor = cursor.plusMonths(1);
        }
        return sum;
    }

    /**
     * First day a person on a PO line is billed on that PO.
     * <ul>
     *   <li>Normally the later of their start on the line and the PO start.</li>
     *   <li>Lead-in: someone who started in the calendar month just before the PO starts (e.g. joined 6 Oct, PO from
     *       1 Nov) is billed on this PO from their start, since no other PO covers those days.</li>
     *   <li>Earlier starts (months before the PO) were covered by older POs, so billing on this PO begins at its start.</li>
     * </ul>
     */
    public static LocalDate billingStart(LocalDate assignmentStart, LocalDate poStart) {
        if (assignmentStart == null) return poStart;
        if (poStart == null || !assignmentStart.isBefore(poStart)) return assignmentStart;
        return assignmentStart.isBefore(earliestBillable(poStart)) ? poStart : assignmentStart;
    }

    /** Earliest day work can be billed on a PO: the first day of the month before it starts (the lead-in month). */
    public static LocalDate earliestBillable(LocalDate poStart) {
        return YearMonth.from(poStart).minusMonths(1).atDay(1);
    }

    public static LocalDate max(LocalDate a, LocalDate b) { return a == null ? b : (b == null ? a : (a.isAfter(b) ? a : b)); }

    /** min where null means "open-ended" (i.e. +infinity). */
    public static LocalDate minOpen(LocalDate a, LocalDate b) { return a == null ? b : (b == null ? a : (a.isBefore(b) ? a : b)); }
}
