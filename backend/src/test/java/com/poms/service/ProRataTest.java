package com.poms.service;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;

import static org.assertj.core.api.Assertions.assertThat;

class ProRataTest {

    private static final BigDecimal RATE = new BigDecimal("9000.00");
    private static final YearMonth MARCH = YearMonth.of(2026, 3); // 31 days

    @Test
    void fullMonthBillsHundredPercent() {
        ProRata.Window w = ProRata.window(MARCH, LocalDate.of(2026, 1, 10), null);
        assertThat(w.activeDays()).isEqualTo(31);
        assertThat(w.fullMonth()).isTrue();
        assertThat(ProRata.amount(RATE, w.activeDays(), w.totalDays())).isEqualByComparingTo("9000.00");
    }

    @Test
    void lwdOnLastDayOfMonthIsStillFullMonth() {
        ProRata.Window w = ProRata.window(MARCH, LocalDate.of(2026, 1, 1), LocalDate.of(2026, 3, 31));
        assertThat(w.fullMonth()).isTrue();
    }

    @Test
    void midMonthHireBillsFromHireDateToMonthEnd() {
        ProRata.Window w = ProRata.window(MARCH, LocalDate.of(2026, 3, 15), null);
        assertThat(w.from()).isEqualTo(LocalDate.of(2026, 3, 15));
        assertThat(w.activeDays()).isEqualTo(17); // 15..31 inclusive
        assertThat(ProRata.amount(RATE, 17, 31)).isEqualByComparingTo("4935.48"); // 9000/31*17
    }

    @Test
    void midMonthResignationBillsUpToAndIncludingLwd() {
        ProRata.Window w = ProRata.window(MARCH, LocalDate.of(2025, 6, 1), LocalDate.of(2026, 3, 25));
        assertThat(w.activeDays()).isEqualTo(25);
        assertThat(ProRata.amount(RATE, 25, 31)).isEqualByComparingTo("7258.06");
    }

    @Test
    void hireAndLwdInSameMonth() {
        ProRata.Window w = ProRata.window(MARCH, LocalDate.of(2026, 3, 10), LocalDate.of(2026, 3, 20));
        assertThat(w.activeDays()).isEqualTo(11);
    }

    @Test
    void notActiveInMonthReturnsNull() {
        assertThat(ProRata.window(MARCH, LocalDate.of(2026, 4, 1), null)).isNull();
        assertThat(ProRata.window(MARCH, LocalDate.of(2025, 1, 1), LocalDate.of(2026, 2, 28))).isNull();
    }

    @Test
    void februaryLeapYearUsesCalendarDays() {
        ProRata.Window w = ProRata.window(YearMonth.of(2028, 2), LocalDate.of(2028, 2, 15), null);
        assertThat(w.totalDays()).isEqualTo(29);
        assertThat(w.activeDays()).isEqualTo(15);
    }

    @Test
    void amountBetweenSpansMonths() {
        // 2 full months + half of a 30-day month
        BigDecimal v = ProRata.amountBetween(new BigDecimal("3000"), LocalDate.of(2026, 1, 1), LocalDate.of(2026, 4, 15));
        assertThat(v).isEqualByComparingTo("10500.00"); // Jan 3000 + Feb 3000 + Mar 3000 + Apr 1500
    }

    @Test
    void billingStartCoversTheLeadInMonthOnly() {
        LocalDate poStart = LocalDate.of(2025, 11, 1);
        // joined 6 Oct, PO from 1 Nov: October is billed on this PO
        assertThat(ProRata.billingStart(LocalDate.of(2025, 10, 6), poStart)).isEqualTo(LocalDate.of(2025, 10, 6));
        assertThat(ProRata.billingStart(LocalDate.of(2025, 10, 1), poStart)).isEqualTo(LocalDate.of(2025, 10, 1));
        // started months earlier (an older PO covered that time): billed from the PO start
        assertThat(ProRata.billingStart(LocalDate.of(2025, 9, 30), poStart)).isEqualTo(poStart);
        assertThat(ProRata.billingStart(LocalDate.of(2025, 1, 13), LocalDate.of(2026, 4, 1))).isEqualTo(LocalDate.of(2026, 4, 1));
        // mid-month PO: the days before it in the same month and the month before are billed too
        assertThat(ProRata.billingStart(LocalDate.of(2025, 10, 7), LocalDate.of(2025, 11, 15))).isEqualTo(LocalDate.of(2025, 10, 7));
        // starting on or after the PO start: unchanged
        assertThat(ProRata.billingStart(LocalDate.of(2025, 11, 20), poStart)).isEqualTo(LocalDate.of(2025, 11, 20));
        assertThat(ProRata.earliestBillable(poStart)).isEqualTo(LocalDate.of(2025, 10, 1));
    }
}
