package com.poms.web.dto;

import java.time.LocalDate;
import java.util.List;

public final class RenewalDtos {
    private RenewalDtos() {}

    /**
     * One person whose contract is due. dueSource = CONTRACT (their contract end date) or PO_END (no contract end
     * date recorded, so the end of the PO they are on is used).
     */
    public record RenewalRow(Long id, String hrCode, String fullName, String role, String team,
                             String projectName, String poNumber, String lineNumber, String lineDescription, Long lineItemId,
                             LocalDate poEndDate, LocalDate contractEndDate, LocalDate dueDate, String dueSource, long daysLeft,
                             String spocName, String spocEmail) {}

    /** rows: due within the window (overdue included). withoutDate: active people with no contract or PO end date. */
    public record RenewalList(LocalDate asOf, int days, List<RenewalRow> rows, int withoutDate) {}

    /** Renew everyone in employeeIds: either to newEndDate, or months after each person's current due date. */
    public record RenewRequest(List<Long> employeeIds, LocalDate newEndDate, Integer months) {}

    /** lastWorkingDay null = their due date. keepPosition: true = vacancy for a replacement, false = position closed. */
    public record TerminateItem(Long employeeId, LocalDate lastWorkingDay, boolean keepPosition) {}
    public record TerminateRequest(List<TerminateItem> items) {}

    public record BulkRowResult(Long employeeId, String hrCode, String fullName, boolean ok, String message) {}
    public record BulkResult(int succeeded, int failed, List<BulkRowResult> results) {}
}
