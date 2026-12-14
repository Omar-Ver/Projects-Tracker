package com.poms.web.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** Employees, onboarding, uniqueness checks, resignation lifecycle and vacancies. */
public final class EmployeeDtos {
    private EmployeeDtos() {}

    /**
     * Onboarding request. Exactly one of {@code lineItemId} or {@code vacancyId} is mandatory
     * (every hire must be tied to a PO line item).
     */
    public record CreateEmployeeRequest(
            @Size(max = 30) String employeeId,          // blank + autoGenerateId=true -> EMP-XXXX
            boolean autoGenerateId,
            @NotBlank(message = "Full name is required") @Size(max = 150) String fullName,
            @Email(message = "Invalid email address") String email,
            @Pattern(regexp = "^$|^[+0-9()\\-\\s.]{7,25}$", message = "Invalid phone number") String phone,
            @NotBlank(message = "Role is required") String role,
            @NotNull(message = "Hire date is required") LocalDate hireDate,
            @PositiveOrZero BigDecimal monthlySalary,
            @Size(max = 2000) String skills,
            @Min(0) @Max(60) Integer experienceYears,
            Long lineItemId,
            Long vacancyId,
            /* optional: start date on the PO (billing start); defaults to hireDate */
            LocalDate poStartDate,
            @Valid Extra extra,
            /* free-slot hire on a line where people already work: the answer to "is this a replacement?" -
               replacesEmployeeId = the person leaving (their replacement vacancy is used or opened), or
               additionalHeadcount = true (an extra person on the line) */
            Long replacesEmployeeId,
            /* when the person being replaced has no last working day yet */
            LocalDate replacedLastWorkingDay,
            Boolean additionalHeadcount,
            /* optional special unit price for this person (default: the vacancy's or the PO line's); needs "POs & Vacancies" */
            @PositiveOrZero BigDecimal unitPrice) {}

    /** HR-sheet details shared by onboarding and editing (all optional). */
    public record Extra(@Size(max = 100) String shortName, @Size(max = 100) String team, @Size(max = 100) String recruiter,
                        @Size(max = 30) String noticePeriod, @PositiveOrZero BigDecimal positionBudget,
                        @Size(max = 500) String resignationReason, LocalDate resignedOn, @Size(max = 2000) String notes,
                        LocalDate contractEndDate) {}

    public record UpdateEmployeeRequest(
            /* optional: change the Employee ID / HR code (e.g. once HR assigns it) */
            @Size(max = 30) String employeeId,
            @NotBlank(message = "Full name is required") @Size(max = 150) String fullName,
            @Email(message = "Invalid email address") String email,
            @Pattern(regexp = "^$|^[+0-9()\\-\\s.]{7,25}$", message = "Invalid phone number") String phone,
            @NotBlank(message = "Role is required") String role,
            @NotNull(message = "Hire date is required") LocalDate hireDate,
            @PositiveOrZero BigDecimal monthlySalary,
            @Size(max = 2000) String skills,
            @Min(0) @Max(60) Integer experienceYears,
            @Valid Extra extra) {}

    /** lastWorkingDay = null removes the LWD (reverts RESIGNING -> HIRED). */
    /** Bulk edit: only the fields that are sent change (an empty string clears a text field). */
    public record BulkEditRequest(@NotEmpty(message = "Select at least one person") List<Long> employeeIds,
                                  @Size(max = 100) String team, @Size(max = 100) String recruiter,
                                  @Size(max = 30) String noticePeriod, LocalDate contractEndDate) {}

    /** Bulk last working day: the same date and replacement decision for everyone selected. */
    public record BulkLastWorkingDayRequest(@NotEmpty(message = "Select at least one person") List<Long> employeeIds,
                                            @NotNull(message = "Choose the last working day") LocalDate lastWorkingDay,
                                            Boolean requireReplacement, @Size(max = 500) String reason) {}

    /** Past PO work entered later: the line, the period (ended before today) and the monthly rate (default: the line's). */
    public record PastAssignmentRequest(@NotNull(message = "Choose the PO line") Long lineItemId,
                                        @NotNull(message = "Choose the start date") LocalDate startDate,
                                        @NotNull(message = "Choose the end date") LocalDate endDate,
                                        @PositiveOrZero BigDecimal monthlyRate, Long projectId) {}

    /** Merge two records: everything of {@code removeId} moves into {@code keepId}, which is kept. */
    public record MergeRequest(@NotNull(message = "Choose the record to keep") Long keepId,
                               @NotNull(message = "Choose the record to merge in") Long removeId) {}

    /**
     * requireReplacement is the decision taken when the resignation is first recorded. Once recorded, changing the
     * date keeps it (cancel the vacancy itself to stop a replacement). allowDuplicateVacancy: the PO line already has
     * another open vacancy and the user confirmed a second one.
     */
    /** Resigned: the reason (optional) and whether to replace them - the last working day is set separately (reminded until it is). */
    public record ResignRequest(@jakarta.validation.constraints.Size(max = 500) String reason,
                                /* open a vacancy to replace them (from the day after the last working day, once set) */
                                @jakarta.validation.constraints.NotNull Boolean requireReplacement, Boolean allowDuplicateVacancy) {}

    public record LastWorkingDayRequest(LocalDate lastWorkingDay, Boolean requireReplacement, Boolean allowDuplicateVacancy) {
        public LastWorkingDayRequest(LocalDate lastWorkingDay, Boolean requireReplacement) { this(lastWorkingDay, requireReplacement, null); }
    }

    /**
     * Re-allocation: move the employee to a free slot on {@code lineItemId} or into the open vacancy {@code vacancyId}
     * from {@code effectiveDate}. The old PO is billed up to the day before.
     */
    public record TransferRequest(Long lineItemId,
                                  Long vacancyId,
                                  /* project the person works under on the new PO (default: the PO's project or the vacancy's) */
                                  Long projectId,
                                  @NotNull(message = "Re-allocation date is required") LocalDate effectiveDate,
                                  /* open a replacement vacancy on the line the employee leaves */
                                  Boolean backfillOldPosition,
                                  /* optional new position budget on the new PO */
                                  @PositiveOrZero BigDecimal positionBudget,
                                  @Size(max = 500) String reason,
                                  /* the salary from the re-allocation date; null keeps the current salary */
                                  @PositiveOrZero BigDecimal newSalary,
                                  /* the job title from the re-allocation: the new position's title; null keeps the current one */
                                  @Size(max = 255) String newRole) {}

    public record UniquenessResult(boolean available, Map<String, String> conflicts,
                                   String normalizedEmail, String normalizedPhone) {}

    public record NextIdResponse(String employeeId) {}

    public record EmployeeSummary(Long id, String employeeId, String fullName, String email, String phone, String role,
                                  LocalDate hireDate, LocalDate lastWorkingDay, String status,
                                  String currentPoNumber, String currentLineNumber, String projectName,
                                  BigDecimal billingRate, String currency,
                                  String shortName, String team, BigDecimal positionBudget, BigDecimal monthlySalary,
                                  Long currentLineItemId, LocalDate contractEndDate, boolean systemEmployeeId,
                                  /* the current PO line's own unit price (billingRate differs when they have a special price) */
                                  BigDecimal linePrice,
                                  /* CONTRACT_END when their contract was not renewed (status stays RESIGNING / RESIGNED); null otherwise */
                                  String exitType,
                                  /* profile details still empty (only those the viewer may see): EMPLOYEE_ID (temporary), EMAIL, PHONE,
                                     SALARY, POSITION_BUDGET, CONTRACT_END, TEAM (optional details are not counted) */
                                  List<String> missing) {}

    public record AssignmentDto(Long id, Long lineItemId, String poNumber, String projectName, String lineNumber,
                                String lineDescription, LocalDate startDate, LocalDate endDate,
                                BigDecimal monthlyRate, boolean active, String endReason, String currency,
                                /* the PO (for changing the price) and its line's own unit price: monthlyRate differs when they have a special price */
                                Long poId, BigDecimal linePrice) {}

    public record VacancyDto(Long id, String status, String role, BigDecimal monthlyRate, Long lineItemId,
                             String poNumber, String projectName, String lineNumber, String lineDescription,
                             String vacatedByEmployeeId, String vacatedByName, LocalDate availableFrom,
                             String filledByEmployeeId, String filledByName, LocalDate filledAt, String currency,
                             BigDecimal positionBudget, String notes, Long projectId,
                             /* opened before its PO arrived: no PO line yet */
                             boolean poMissing, java.time.Instant createdAt,
                             /* why it was cancelled, when and by whom (CANCELLED only) */
                             String cancelReason, java.time.Instant cancelledAt, String cancelledBy,
                             /* counters: opened on, days open (holds left out) and days on hold, up to today or until filled / cancelled */
                             LocalDate openedOn, int daysOpen, int daysOnHold,
                             /* the current hold (ON_HOLD) or the last one: since when, why and by whom */
                             LocalDate holdSince, String holdReason, String heldBy,
                             String team) {}

    /** Cancelling a vacancy needs a reason. */
    public record VacancyCancelRequest(@jakarta.validation.constraints.NotBlank(message = "Give the reason for cancelling") @Size(max = 500) String reason) {}
    public record VacancyHoldRequest(@Size(max = 500) String reason) {}
    public record VacancyTeamRequest(@Size(max = 100) String team) {}

    /** Who the vacancy replaces and who filled it (the final state; null clears). */
    public record VacancyLinksRequest(Long vacatedByEmployeeId, Long filledByEmployeeId) {}

    public record EmployeeDetail(Long id, String employeeId, String fullName, String email, String phone, String role,
                                 LocalDate hireDate, LocalDate lastWorkingDay, String status, BigDecimal monthlySalary,
                                 String skills, Integer experienceYears, Boolean replacementRequested,
                                 AssignmentDto currentAssignment, List<AssignmentDto> poHistory,
                                 List<VacancyDto> vacanciesCreated,
                                 String shortName, String team, String recruiter, String noticePeriod,
                                 BigDecimal positionBudget, String resignationReason, LocalDate resignedOn, String notes,
                                 LocalDate contractEndDate, boolean systemEmployeeId,
                                 /* unit price minus position budget / minus salary: only for roles that may see margins */
                                 BigDecimal marginOnBudget, BigDecimal marginOnSalary,
                                 /* who replaced whom, oldest first, with this person in it (self = true); empty if none */
                                 List<ReplacementStep> replacementChain, String exitType) {}

    public record LifecycleChange(EmployeeDetail employee, VacancyDto vacancyCreated, List<String> messages) {}

    /**
     * One person in a replacement chain. vacancyId / replacedOn: the replacement vacancy this person filled and when
     * (null for the first person in the chain).
     */
    public record ReplacementStep(Long employeePk, String employeeId, String fullName, String role, String status,
                                  LocalDate lastWorkingDay, Long vacancyId, LocalDate replacedOn, boolean self) {}

    /**
     * Someone a new hire can replace: leaving or gone and not replaced yet, or working on the chosen line.
     * onThisLine: currently on the chosen PO line. openVacancyId: their open replacement vacancy (closed by the replacement).
     */
    public record ReplacementCandidate(Long employeePk, String employeeId, String fullName, String role, String status,
                                       LocalDate lastWorkingDay, String projectName, String poNumber, String lineNumber,
                                       Long openVacancyId, boolean onThisLine) {}

    /** Record that this person replaces {@code leaverId} (null removes the link). The leaver's last working day only if they have none. */
    public record ReplacesRequest(Long leaverId, LocalDate leaverLastWorkingDay) {}
}
