package com.poms.domain;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

class PurchaseOrderStatusTest {

    private static PurchaseOrder po(LocalDate end) {
        return new PurchaseOrder("PO-1", null, LocalDate.of(2025, 1, 1), end, "EGP");
    }

    @Test
    void activePoShowsEndedOnceItsEndDateHasPassed() {
        PurchaseOrder p = po(LocalDate.of(2025, 12, 31));
        assertThat(p.displayStatus(LocalDate.of(2025, 12, 31))).isEqualTo("ACTIVE"); // last day still active
        assertThat(p.displayStatus(LocalDate.of(2026, 1, 1))).isEqualTo("ENDED");
        p.setEndDate(LocalDate.of(2026, 6, 30));                                     // extended: active again
        assertThat(p.displayStatus(LocalDate.of(2026, 1, 1))).isEqualTo("ACTIVE");
    }

    @Test
    void closedPoStaysClosed() {
        PurchaseOrder p = po(LocalDate.of(2025, 12, 31));
        p.setStatus(PoStatus.CLOSED);
        assertThat(p.displayStatus(LocalDate.of(2026, 3, 1))).isEqualTo("CLOSED");
    }
}
