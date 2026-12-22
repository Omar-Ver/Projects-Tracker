package com.poms.web.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** People still working after their PO ended: keep invoicing it while it has money, or wait for the next PO. */
public final class PoEndDtos {
    private PoEndDtos() {}

    /** action: CONTINUE or WAIT. monthlyRate: the price while they wait for a PO (null = the same as now). */
    public record Choice(@NotNull Long assignmentId, @NotNull @Pattern(regexp = "CONTINUE|WAIT") String action,
                         @DecimalMin(value = "0.01", message = "Enter a price above zero") @Digits(integer = 12, fraction = 2) BigDecimal monthlyRate) {}

    public record Request(@NotNull @Size(max = 2000) List<@Valid @NotNull Choice> choices) {}

    public record Row(Long assignmentId, Long employeePk, String employeeId, String employeeName, String status, String role,
                      Long projectId, String projectName, Long poId, String poNumber, String poStatus, LocalDate poEndDate,
                      String lineNumber, String lineDescription, String currency,
                      /* their unit price now, and what the line bills of it (never above its own price); null without the right to see prices */
                      BigDecimal monthlyRate, BigDecimal billedRate,
                      /* first day nothing is billed */ LocalDate from,
                      LocalDate lastWorkingDay, LocalDate contractEndDate,
                      /* money left on the line, for everyone on it */ BigDecimal lineLeft,
                      /* with everyone chosen to continue on this line: the last day the money covers (null = none) */ LocalDate coveredUntil,
                      /* they were invoiced past the PO end already and the money ran out */ boolean ranOut,
                      /* CONTINUE or WAIT: as chosen, else what the app suggests */ String action,
                      /* days still open up to today, at the price now */ BigDecimal openAmount) {}

    public record Applied(int continued, int waiting) {}
}
