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
            /* null only while the hiring date isn't known (hireDatePending) */ LocalDate hireDate,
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
            /* optional special unit price for this person (default: the vacancy's or the PO line's); needs "Unit prices & billing dates" */
            @PositiveOrZero BigDecimal unitPrice,
            /* the position is filled but the hiring date isn't known yet (hireDate empty): set later, with reminders */
            Boolean hireDatePending,
            /* hired from the Talent Pool: the accepted candidate they were */
            Long talentCandidateId,
            /* null = not given (a CV or the Talent Pool may fill it); "" = none */ @Size(max = 300) String linkedin) {}

    /** HR-sheet details shared by onboarding and editing (all optional). */
    public record Extra(@Size(max = 100) String shortName, @Size(max = 100) String team, @Size(max = 100) String recruiter,
                        @Size(max = 30) String noticePeriod, @PositiveOrZero BigDecimal positionBudget,
                        @Size(max = 500) String resignationReason, LocalDate resignedOn, @Size(max = 2000) String notes,
                        LocalDate contractEndDate,
                        /* Junior, Mid, Senior or a custom level */
                        @Size(max = 50) String seniority) {}

    public record UpdateEmployeeRequest(
            /* optional: change the Employee ID / HR code (e.g. once HR assigns it) */
            @Size(max = 30) String employeeId,
            @NotBlank(message = "Full name is required") @Size(max = 150) String fullName,
            @Email(message = "Invalid email address") String email,
            /* checked by Phones: one saved before its rules stays as it is */ @Size(max = 40) String phone,
            @NotBlank(message = "Role is required") String role,
            /* null only while the hiring date isn't known (hireDatePending) */ LocalDate hireDate,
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

    /**
     * Fix a PO history entry: its PO line, period and rate. The current line: its start, or (put on the wrong line by
     * mistake) the right line or open position. Empty = unchanged.
     */
    public record HistoryEntryRequest(Long lineItemId, LocalDate startDate, LocalDate endDate, @PositiveOrZero BigDecimal monthlyRate,
                                      /* current line only: the open position they belong in */ Long vacancyId,
                                      @Size(max = 300, message = "At most 300 characters") String reason) {}

    /** Merge two records: everything of {@code removeId} moves into {@code keepId}, which is kept. */
    public record MergeRequest(@NotNull(message = "Choose the record to keep") Long keepId,
                               @NotNull(message = "Choose the record to merge in") Long removeId) {}

    /**
     * requireReplacement is the decision taken when the resignation is first recorded. Once recorded, changing the
     * date keeps it (cancel the vacancy itself to stop a replacement). allowDuplicateVacancy: the PO line already has
     * another open vacancy and the user confirmed a second one.
     */
    /** Resigned: the reason (optional) and whether to replace them - the last working day is set separately (reminded until it is). */
    /** A candidate waiting to join who turned the offer down. */
    public record DropRequest(@jakarta.validation.constraints.NotBlank @jakarta.validation.constraints.Size(max = 500) String reason) {}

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
                                   String normalizedEmail, String normalizedPhone,
                                   /* the phone / e-mail belongs to a blacklisted person: adding needs an approved request */
                                   BlacklistMatch blacklisted) {}

    /** fields = which of email / phone matched; canRequest = they have left, so a re-hire can be sent for approval. */
    public record BlacklistMatch(Long employeePk, String employeeId, String fullName, String status, String reason,
                                 java.util.List<String> fields, boolean canRequest) {}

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
                                  /* profile details still empty (only those the viewer may see): EMPLOYEE_ID (temporary), HIRE_DATE, EMAIL, PHONE,
                                     SALARY, POSITION_BUDGET, CONTRACT_END, TEAM (optional details, the work e-mail included, are not counted; always empty for someone who dropped) */
                                  List<String> missing,
                                  String seniority,
                                  /* blacklisted: can't be added again or re-hired without approval */
                                  boolean blacklisted,
                                  /* company e-mail (only for those who see contact details) */
                                  String workEmail,
                                  /* the current PO is over: ENDED, CLOSED, or CONTINUES (still invoiced after its end); null while it is active */
                                  String poState) {}

    public record AssignmentDto(Long id, Long lineItemId, String poNumber, String projectName, String lineNumber,
                                String lineDescription, LocalDate startDate, LocalDate endDate,
                                BigDecimal monthlyRate, boolean active, String endReason, String currency,
                                /* the PO (for changing the price) and its line's own unit price: monthlyRate differs when they have a special price */
                                Long poId, BigDecimal linePrice,
                                /* entered for dates after its PO ended: billed past the PO end while the line has budget */
                                boolean pastPoEnd,
                                /* the project's client (e.g. Vodafone) */
                                String clientName,
                                /* the PO's end, and the last day still invoiced after it once that was confirmed */
                                LocalDate poEndDate, LocalDate pastEndUntil, boolean poClosed) {}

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
                             String team,
                             /* requested for this candidate from their profile (Reserve the position) */
                             Long requestedForId, String requestedForEmployeeId, String requestedForName,
                             /* profile ids, for links: who left the position and who filled it */
                             Long vacatedById, Long filledById,
                             /* the level it asks for: chosen, from the title, or that of the person who left */
                             String seniority) {}

    /**
     * From a candidate's profile: the leaver's exact position (their PO line, rate and role). RESERVE opens it
     * for this candidate; PLACE also starts the candidate on it from {@code startDate}, as the leaver's replacement.
     */
    /** Open a vacancy to replace this person: their PO line and project unless changed here. */
    public record ReplacementVacancyRequest(Long lineItemId, Long projectId, LocalDate availableFrom) {}

    /**
     * Either leaverId (that person's exact position), vacancyId (a position already reserved for the candidate), or a
     * brand-new position: projectId + role (+ optional PO line, rate, who it replaces, needed-from date and notes).
     */
    public record ReplacementPositionRequest(Long leaverId,
                                             @NotNull @Pattern(regexp = "RESERVE|PLACE") String mode,
                                             LocalDate startDate,
                                             Long vacancyId,
                                             Long projectId,
                                             @Size(max = 150) String role,
                                             Long lineItemId,
                                             @PositiveOrZero BigDecimal monthlyRate,
                                             @Size(max = 150) String replacing,
                                             LocalDate availableFrom,
                                             @Size(max = 400) String notes) {
        public ReplacementPositionRequest(Long leaverId, String mode, LocalDate startDate) {
            this(leaverId, mode, startDate, null, null, null, null, null, null, null, null);
        }
    }

    /** Cancelling a vacancy needs a reason. */
    public record VacancyCancelRequest(@jakarta.validation.constraints.NotBlank(message = "Give the reason for cancelling") @Size(max = 500) String reason) {}
    public record VacancyHoldRequest(@Size(max = 500) String reason) {}
    public record VacancyTeamRequest(@Size(max = 100) String team) {}
    public record VacancyBudgetRequest(@PositiveOrZero(message = "The budget can't be below 0")
                                       @jakarta.validation.constraints.Digits(integer = 12, fraction = 2, message = "Enter an amount with at most 2 decimals") BigDecimal positionBudget) {}

    /** The details of an open or on-hold position (its PO line and rate have their own actions). */
    public record VacancyDetailsRequest(@NotBlank(message = "Job title is required") @Size(max = 150) String role,
                                        @Size(max = 100) String team, Long projectId, LocalDate availableFrom,
                                        @PositiveOrZero BigDecimal positionBudget, @Size(max = 500) String notes,
                                        /* null = leave it; "" = back to the one in the title */ @Size(max = 50) String seniority) {}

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
                                 List<ReplacementStep> replacementChain, String exitType, String seniority,
                                 /* blacklisted, with why, by whom and when (the reason only for those dealing with the blacklist) */
                                 boolean blacklisted, String blacklistReason, String blacklistedBy, LocalDate blacklistedOn,
                                 /* the hiring date isn't known yet (hireDate is then empty) */
                                 boolean hireDatePending,
                                 /* company e-mail (only for those who see contact details) */
                                 String workEmail,
                                 /* working (or joining) without a PO: the position held until it arrives; null otherwise */
                                 WaitingForPo waitingForPo,
                                 /* their LinkedIn profile, and when their picture was set (null = none) */
                                 String linkedin, java.time.Instant pictureAt) {}

    /** since: works without a PO from this day. monthlyRate: the temporary unit price (null: not set, or not shown to this user). */
    public record WaitingForPo(Long vacancyId, String projectName, LocalDate since, BigDecimal monthlyRate, String currency,
                               /* on a PO that started later: the last day it doesn't cover, and what those days are worth */
                               LocalDate uncoveredUntil, BigDecimal uncoveredAmount) {}

    /** The temporary unit price until the PO arrives; empty clears it. */
    public record TemporaryPriceRequest(@Positive(message = "Enter a price above zero, or clear it")
                                        @Digits(integer = 12, fraction = 2, message = "At most 2 decimals") BigDecimal monthlyRate) {}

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
                                       Long openVacancyId, boolean onThisLine, String seniority) {}

    /** Record that this person replaces {@code leaverId} (null removes the link). The leaver's last working day only if they have none. */
    public record ReplacesRequest(Long leaverId, LocalDate leaverLastWorkingDay) {}

    /** A file on a person's profile (without its contents). kind: EMAIL, PDF, IMAGE or WORD; cv = the caliber CV. */
    public record AttachmentDto(Long id, String kind, String fileName, String contentType, long sizeBytes,
                                String note, String uploadedBy, java.time.Instant uploadedAt, boolean cv, String docType) {}

    public record AttachmentNoteRequest(@Size(max = 500) String note, @Size(max = 40) String docType) {}

    /** A saved e-mail opened for reading: headers, body (HTML and/or text) and its own attachments (index = position in the list). */
    public record EmailView(String subject, String from, String to, String cc, String date, String html, String text, List<EmailPart> attachments) {}

    public record EmailPart(int index, String name, String contentType, long sizeBytes) {}
}
