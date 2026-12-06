package com.poms.web.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public final class CostSplitDtos {
    private CostSplitDtos() {}

    /** One line's part: an amount of the person's monthly unit price. */
    public record ShareInput(@NotNull(message = "Choose the PO line") Long lineItemId,
                             @NotNull(message = "Enter the amount") BigDecimal amount) {}

    /** fromMonth / toMonth are "YYYY-MM"; the same month twice = one month only. */
    public record CostSplitRequest(@NotBlank(message = "Choose the first month") String fromMonth,
                                   @NotBlank(message = "Choose the last month") String toMonth,
                                   @NotEmpty(message = "Add the PO lines that share the cost") List<@Valid ShareInput> shares,
                                   @Size(max = 500) String note) {}

    public record StopRequest(@NotBlank(message = "Choose the last month") String lastMonth) {}
    public record CancelRequest(@NotBlank(message = "Give the reason for cancelling") @Size(max = 500) String reason) {}

    /** amount = the share of the current unit price (it follows unit price changes); enteredAmount = as entered. */
    public record ShareDto(Long lineItemId, String poNumber, String lineNumber, String description, String projectName,
                           boolean ownLine, double percent, BigDecimal amount, BigDecimal enteredAmount) {}

    public record CostSplitDto(Long id, String status, String fromMonth, String toMonth, LocalDate startDate, LocalDate endDate,
                               boolean oneMonth, BigDecimal unitPrice, BigDecimal unitPriceWhenSet, String currency,
                               Long ownLineItemId, String ownPoNumber, String ownLineNumber, List<ShareDto> shares,
                               List<String> invoicedMonths, String note, String createdBy, Instant createdAt,
                               String cancelReason, String cancelledBy, Instant cancelledAt) {}

    /** A PO line the cost can go to. */
    public record LineOption(Long lineItemId, Long poId, String poNumber, String projectName, String lineNumber, String description,
                             BigDecimal monthlyRate, LocalDate poStart, LocalDate poEnd, String poStatus, boolean ownLine) {}

    /** What the split form needs: the person's own line, their unit price and the lines it can be split with. */
    public record Options(Long assignmentId, Long ownLineItemId, String ownPoNumber, String ownLineNumber, String ownDescription,
                          BigDecimal unitPrice, String currency, LocalDate from, LocalDate to, List<LineOption> lines) {}
}
