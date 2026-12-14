package com.poms.web.dto;

import java.time.LocalDate;
import java.util.List;

public final class RenewalDtos {
    private RenewalDtos() {}

    /**
     * One person due. dueSource = CONTRACT (contract end date, Contracts view) or PO_END (the end date of the PO
     * they are on, POs view; also the fallback for the PDF when no contract end date is recorded).
     */
    public record RenewalRow(Long id, String hrCode, String fullName, String role, String team,
                             String projectName, String poNumber, String lineNumber, String lineDescription, Long lineItemId,
                             LocalDate poEndDate, LocalDate contractEndDate, LocalDate dueDate, String dueSource, long daysLeft,
                             String spocName, String spocEmail) {}

    /** rows: due in the month (yyyy-MM). withoutDate: active people with no contract end date. Counts: both views for that month. */
    public record RenewalList(LocalDate asOf, String month, String type, boolean overdue, List<RenewalRow> rows, int withoutDate,
                              int contractCount, int poCount, int overdueEarlier,
                              /* people still working whose contract runs today or later / everyone still working */
                              int activeContracts, int activePeople) {}

    public record FillResult(int filled) {}

    /** Renew everyone in employeeIds: either to newEndDate, or months after each person's current due date. */
    public record RenewRequest(List<Long> employeeIds, LocalDate newEndDate, Integer months) {}

    /** lastWorkingDay null = their due date. keepPosition: true = vacancy for a replacement, false = position closed. */
    /** reason: why the contract ends (empty = "Contract not renewed") */
    public record TerminateItem(Long employeeId, LocalDate lastWorkingDay, boolean keepPosition, String reason) {}
    public record TerminateRequest(List<TerminateItem> items) {}

    public record BulkRowResult(Long employeeId, String hrCode, String fullName, boolean ok, String message) {}
    public record BulkResult(int succeeded, int failed, List<BulkRowResult> results) {}
}
