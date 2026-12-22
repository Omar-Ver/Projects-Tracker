package com.poms.service;

import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

/** The day a PO's money is used up at today's monthly spending. */
class RunOutTest {
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 22);

    private static LocalDate lasts(String left, String monthly) { return OverviewService.lasts(new BigDecimal(left), new BigDecimal(monthly), TODAY); }

    @Test
    void countsWholeMonthsThenDays() {
        assertThat(lasts("30000", "10000")).isEqualTo(LocalDate.of(2027, 3, 22));
        assertThat(lasts("15000", "10000")).isEqualTo(LocalDate.of(2027, 2, 6));   // a month to Jan 22, then half of January's 31 days
        assertThat(lasts("1", "10000")).isEqualTo(TODAY);
    }

    @Test
    void nothingLeftIsTodayAndNothingBilledIsNever() {
        assertThat(lasts("0", "10000")).isEqualTo(TODAY);
        assertThat(lasts("-5", "10000")).isEqualTo(TODAY);
        assertThat(lasts("5000", "0")).isNull();
        assertThat(lasts("99999999", "1")).isNull();
    }
}
