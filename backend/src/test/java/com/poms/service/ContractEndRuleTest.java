package com.poms.service;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

/** One-year contracts from the hire date, renewed yearly. */
class ContractEndRuleTest {

    private static LocalDate d(String s) { return LocalDate.parse(s); }

    @Test
    void firstYearEndsTheDayBeforeTheAnniversary() {
        assertThat(EmployeeService.defaultContractEnd(d("2025-01-01"), d("2025-06-01"))).isEqualTo(d("2025-12-31"));
        assertThat(EmployeeService.defaultContractEnd(d("2025-02-01"), d("2025-06-01"))).isEqualTo(d("2026-01-31"));
    }

    @Test
    void laterYearsUseTheCurrentTerm() {
        assertThat(EmployeeService.defaultContractEnd(d("2023-03-15"), d("2026-11-29"))).isEqualTo(d("2027-03-14"));
        assertThat(EmployeeService.defaultContractEnd(d("2025-01-01"), d("2026-11-29"))).isEqualTo(d("2026-12-31"));
        // ends today: still this term
        assertThat(EmployeeService.defaultContractEnd(d("2025-11-29"), d("2026-11-28"))).isEqualTo(d("2026-11-28"));
        // leap day hire
        assertThat(EmployeeService.defaultContractEnd(d("2024-02-29"), d("2024-03-01"))).isEqualTo(d("2025-02-28"));
    }
}
