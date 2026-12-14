package com.poms.web.dto;

import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/** One-time rewards for a person, billed on a chosen month's invoice against a chosen PO line. */
public final class RewardDtos {
    private RewardDtos() {}

    public record RewardRequest(
            @NotNull(message = "Amount is required") @Positive(message = "Amount must be more than 0")
            @Digits(integer = 12, fraction = 2, message = "Up to 2 decimals") BigDecimal amount,
            @NotNull(message = "Billing month is required") @Pattern(regexp = "^\\d{4}-(0[1-9]|1[0-2])$", message = "Use YYYY-MM") String month,
            @NotNull(message = "PO line item is required") Long lineItemId,
            @Size(max = 100) String reference,
            @Size(max = 500) String note,
            /** "yes, add it anyway" after the pop-up warned the month is after the PO ended (or the PO is closed) */
            Boolean afterPoEnd,
            /* charged on a line of the following PO instead: the line it was meant for (on the PO that ended) */
            Long movedFromLineItemId,
            /* what the charge is, for its history: e.g. Monthly award, Reallocation, Other */
            @Size(max = 60) String chargeKind) {
        public RewardRequest(BigDecimal amount, String month, Long lineItemId, String reference, String note) {
            this(amount, month, lineItemId, reference, note, null, null, null);
        }
    }

    /** What the person is billed for a month: their PO line(s) for the days on them, plus rewards already added. */
    public record MonthTotal(String month, String currency, BigDecimal billing, BigDecimal rewards, BigDecimal salary) {}

    /** invoicedOn = numbers of issued invoices that already contain this reward. */
    public record RewardDto(Long id, Long employeePk, String employeeId, String employeeName, int year, int month,
                            BigDecimal amount, String currency, Long lineItemId, String poNumber, String lineNumber,
                            String lineDescription, String projectName, String reference, String note,
                            String createdBy, Instant createdAt, List<String> invoicedOn) {}
}
