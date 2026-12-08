package com.poms.web.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

public final class LineChargeDtos {
    private LineChargeDtos() {}

    /** A charge on a PO line without a candidate: an amount per month over a period (a whole month by default). */
    public record LineChargeRequest(@NotNull(message = "Start date is required") LocalDate from,
                                    @NotNull(message = "End date is required") LocalDate to,
                                    @NotNull(message = "Monthly amount is required") BigDecimal monthlyAmount,
                                    @NotBlank(message = "A reason is required") @Size(max = 500) String reason) {}

    /** total = what it bills over the whole period (pro-rated by day, like a person on the line). */
    public record LineChargeDto(Long id, Long lineItemId, String lineNumber, String lineDescription, LocalDate from, LocalDate to,
                                BigDecimal monthlyAmount, BigDecimal total, String currency, String reason,
                                String createdBy, Instant createdAt) {}
}
