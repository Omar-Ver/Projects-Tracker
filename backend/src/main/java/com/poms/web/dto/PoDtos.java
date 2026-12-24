package com.poms.web.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Projects, purchase orders and line items. */
public final class PoDtos {
    private PoDtos() {}

    public record ProjectRequest(
            @NotBlank(message = "Project name is required") @Size(max = 150) String name,
            @Size(max = 150) String clientName,   // older callers: a client with this name is used, or created
            Long clientId,
            @Size(max = 1000) String description,
            @Size(max = 150) String spocName,
            @Email(message = "Invalid SPOC email") @Size(max = 200) String spocEmail) {}

    public record ProjectDto(Long id, String name, String clientName, Long clientId, String description, int poCount, int sharedPoCount,
                             String spocName, String spocEmail) {}

    public record LineItemRequest(
            @NotBlank(message = "Line number is required") @Size(max = 20) String lineNumber,
            @NotBlank(message = "Description is required") String description,
            @NotNull(message = "Monthly rate is required") @PositiveOrZero BigDecimal monthlyRate,
            @NotNull(message = "Headcount is required") @DecimalMin(value = "0", inclusive = false, message = "Headcount must be more than 0") BigDecimal headcount,
            /* ignored: the budget is always monthlyRate x headcount x PO months */
            @PositiveOrZero BigDecimal allocatedAmount,
            /* optional: position budget per position on this line (empty = to be set) */
            @PositiveOrZero BigDecimal positionBudget) {}

    public record PurchaseOrderRequest(
            @NotBlank(message = "PO number is required") @Size(max = 50) String poNumber,
            @NotNull(message = "Project is required") Long projectId,
            @NotNull(message = "Start date is required") LocalDate startDate,
            @NotNull(message = "End date is required") LocalDate endDate,
            @Size(min = 3, max = 3) String currency,
            @NotEmpty(message = "At least one line item is required") List<@Valid LineItemRequest> lineItems,
            @Size(max = 150) String spocName,
            @Email(message = "Invalid SPOC email") @Size(max = 200) String spocEmail) {}

    /** One line read from a PO file, for updating an existing PO. Empty fields keep the PO's current value. */
    public record FileLine(
            @NotBlank(message = "Line number is required") @Size(max = 20) String lineNumber,
            String description,
            @PositiveOrZero BigDecimal monthlyRate,
            @DecimalMin(value = "0", inclusive = false, message = "Headcount must be more than 0") BigDecimal headcount) {}

    /**
     * Update an existing PO from a file: header fields that are empty keep their value, lines are matched by line
     * number (changed ones are updated, unknown ones added). Lines that aren't in the file stay as they are.
     */
    public record PoFileUpdateRequest(
            LocalDate startDate, LocalDate endDate,
            @Size(min = 3, max = 3) String currency,
            @Size(max = 150) String spocName,
            @Email(message = "Invalid SPOC email") @Size(max = 200) String spocEmail,
            /* only the lines to add or change (may be empty when only the header changes) */
            List<@Valid FileLine> lines,
            /* a changed rate also applies to the people on the line now (whole period); otherwise only the line changes */
            boolean applyRateToCurrent) {}

    /** Edit a PO header. Line items are edited individually. */
    public record PurchaseOrderUpdateRequest(
            @NotBlank(message = "PO number is required") @Size(max = 50) String poNumber,
            @NotNull(message = "Project is required") Long projectId,
            @NotNull(message = "Start date is required") LocalDate startDate,
            @NotNull(message = "End date is required") LocalDate endDate,
            @NotBlank @Size(min = 3, max = 3) String currency,
            @Size(max = 150) String spocName,
            @Email(message = "Invalid SPOC email") @Size(max = 200) String spocEmail) {}

    /** Set (or clear, with a blank name) the SPOC on several POs at once. */
    public record SpocAssignRequest(@NotEmpty(message = "Pick at least one PO") List<Long> poIds,
                                    @Size(max = 150) String spocName,
                                    @Email(message = "Invalid SPOC email") @Size(max = 200) String spocEmail) {}

    /**
     * Edit a line item. {@code applyRateToCurrent}: also move the employees currently on this line (and its
     * open vacancies) to the new rate; otherwise only future hires get it.
     */
    public record LineItemUpdateRequest(
            @NotBlank(message = "Line number is required") @Size(max = 20) String lineNumber,
            @NotBlank(message = "Description is required") String description,
            @NotNull(message = "Monthly rate is required") @PositiveOrZero BigDecimal monthlyRate,
            @NotNull(message = "Headcount is required") @DecimalMin(value = "0", inclusive = false, message = "Headcount must be more than 0") BigDecimal headcount,
            /* ignored: the budget is always line rate x headcount x PO months */
            @PositiveOrZero BigDecimal allocatedAmount,
            boolean applyRateToCurrent,
            /* with applyRateToCurrent: the date the new rate starts for current people (empty = correct their whole period) */
            java.time.LocalDate applyRateFrom,
            /* position budget per position on this line (empty clears it) */
            @PositiveOrZero BigDecimal positionBudget) {}

    /** Change one person's monthly rate on a line. effectiveFrom empty (or their start date) = correct the whole period;
     *  a later date splits the allocation: old rate until the day before, new rate from that date. */
    public record AssignmentRateRequest(@NotNull(message = "Monthly rate is required") @PositiveOrZero BigDecimal monthlyRate,
                                        java.time.LocalDate effectiveFrom) {}

    /** Move the date a person started on a line (billing on this line follows it; issued invoices never change). */
    public record PositionBudgetRequest(@NotNull(message = "Position budget is required") @PositiveOrZero BigDecimal positionBudget) {}

    public record AssignmentStartRequest(@NotNull(message = "Start date is required") LocalDate startDate) {}
    /** endDate only for time that has ended (the current line runs to the PO end or the last working day). */
    public record AssignmentPeriodRequest(@NotNull(message = "Start date is required") LocalDate startDate, LocalDate endDate) {}

    /** Change an open vacancy's monthly rate (what the replacement will be billed). */
    /**
     * Open a vacant position on a project. lineItemId is optional: leave it out when the PO hasn't arrived yet and
     * the position is marked "PO missing" until one is assigned. monthlyRate defaults to the line's rate.
     */
    public record VacancyCreateRequest(
            @NotNull(message = "Choose the project") Long projectId,
            @NotBlank(message = "Job title is required") @Size(max = 150) String role,
            Long lineItemId,
            @PositiveOrZero BigDecimal monthlyRate,
            LocalDate availableFrom,
            @PositiveOrZero BigDecimal positionBudget,
            @Size(max = 500) String notes,
            /* the line already has an open vacancy: true = the user confirmed a second one */
            Boolean allowDuplicate,
            @Size(max = 100) String team,
            /* Junior, Mid, Senior or a custom level; empty = from the title */
            @Size(max = 50) String seniority) {}

    /** Who holds a PO line right now: used to ask "is this new hire replacing someone?" before onboarding. */
    public record LineOccupancy(Long lineItemId, String poNumber, String lineNumber, String description, long slots, long freeSlots,
                                List<LineOccupant> people, List<LineVacancy> openVacancies) {}

    /** openVacancyId: their open replacement vacancy; replacedBy: who already filled their replacement vacancy. */
    public record LineOccupant(Long employeePk, String employeeId, String name, String status, LocalDate startDate,
                               LocalDate lastWorkingDay, Boolean replacementRequested, Long openVacancyId, String replacedBy,
                               String role, String seniority) {}

    public record LineVacancy(Long id, String role, String vacatedByEmployeeId, String vacatedByName, LocalDate availableFrom) {}

    /** Put a "PO missing" position on a PO line once the PO arrives. monthlyRate defaults to the line's rate. */
    /** positionBudget: a new budget for the position; null keeps the one it has (the line's when it has none). */
    public record VacancyPoRequest(@NotNull(message = "Choose the PO line") Long lineItemId, @PositiveOrZero BigDecimal monthlyRate,
                                   @PositiveOrZero(message = "The budget can't be below 0")
                                   @jakarta.validation.constraints.Digits(integer = 12, fraction = 2, message = "Enter an amount with at most 2 decimals") BigDecimal positionBudget) {}

    public record VacancyRateRequest(@NotNull(message = "Monthly rate is required") @PositiveOrZero BigDecimal monthlyRate) {}

    public record StatusRequest(@NotBlank String status) {}

    public record LineItemDto(Long id, String lineNumber, String description, BigDecimal monthlyRate, BigDecimal headcount,
                              BigDecimal allocatedAmount, long activeCount, long openVacancies, long availableSlots, BigDecimal positionBudget) {}

    public record PurchaseOrderDto(Long id, String poNumber, Long projectId, String projectName, LocalDate startDate,
                                   LocalDate endDate, String currency, String status, BigDecimal totalValue,
                                   List<LineItemDto> lineItems,
                                   /* other projects with people or vacancies on this PO */
                                   List<Long> sharedProjectIds, List<String> sharedProjectNames,
                                   String spocName, String spocEmail,
                                   /* the client of its project: only that client's projects may use it */
                                   Long clientId, String clientName) {}

    /** A selectable allocation for onboarding: a free line item slot or an open vacancy. */
    public record AllocationOption(String type, Long lineItemId, Long vacancyId, String poNumber, String projectName,
                                   String lineNumber, String description, BigDecimal monthlyRate, long availableSlots,
                                   String vacatedByEmployeeId, LocalDate availableFrom, String currency,
                                   /* position budget to pre-fill for the new hire: the vacancy's, else the line's */
                                   BigDecimal positionBudget,
                                   /* job title: the vacancy's role, or the line description for a free slot */
                                   String title,
                                   /* the vacancy's team (a new hire there joins it) */
                                   String team,
                                   /* a vacancy's role and seniority (from whoever left it when not set), taken over by the new hire */
                                   String role, String seniority) {}
}
