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
}
