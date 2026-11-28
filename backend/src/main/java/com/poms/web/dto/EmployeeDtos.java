package com.poms.web.dto;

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
            @NotBlank(message = "Email is required") @Email(message = "Invalid email address") String email,
            @NotBlank(message = "Phone number is required")
            @Pattern(regexp = "^[+0-9()\\-\\s.]{7,25}$", message = "Invalid phone number") String phone,
            @NotBlank(message = "Role is required") String role,
            @NotNull(message = "Hire date is required") LocalDate hireDate,
            @PositiveOrZero BigDecimal monthlySalary,
            @Size(max = 2000) String skills,
            @Min(0) @Max(60) Integer experienceYears,
            Long lineItemId,
            Long vacancyId,
            /* optional: start date on the PO (billing start); defaults to hireDate */
            LocalDate poStartDate) {}

    public record UpdateEmployeeRequest(
            @NotBlank(message = "Full name is required") @Size(max = 150) String fullName,
            @NotBlank(message = "Email is required") @Email(message = "Invalid email address") String email,
            @NotBlank(message = "Phone number is required")
            @Pattern(regexp = "^[+0-9()\\-\\s.]{7,25}$", message = "Invalid phone number") String phone,
            @NotBlank(message = "Role is required") String role,
            @NotNull(message = "Hire date is required") LocalDate hireDate,
            @PositiveOrZero BigDecimal monthlySalary,
            @Size(max = 2000) String skills,
            @Min(0) @Max(60) Integer experienceYears) {}

    /** lastWorkingDay = null removes the LWD (reverts RESIGNING -> HIRED). */
    public record LastWorkingDayRequest(LocalDate lastWorkingDay, Boolean requireReplacement) {}

    public record TransferRequest(@NotNull(message = "Target line item is required") Long lineItemId,
                                  @NotNull(message = "Effective date is required") LocalDate effectiveDate) {}

    public record UniquenessResult(boolean available, Map<String, String> conflicts,
                                   String normalizedEmail, String normalizedPhone) {}

    public record NextIdResponse(String employeeId) {}

    public record EmployeeSummary(Long id, String employeeId, String fullName, String email, String phone, String role,
                                  LocalDate hireDate, LocalDate lastWorkingDay, String status,
                                  String currentPoNumber, String currentLineNumber, String projectName,
                                  BigDecimal billingRate, String currency) {}

    public record AssignmentDto(Long id, Long lineItemId, String poNumber, String projectName, String lineNumber,
                                String lineDescription, LocalDate startDate, LocalDate endDate,
                                BigDecimal monthlyRate, boolean active, String endReason, String currency) {}

    public record VacancyDto(Long id, String status, String role, BigDecimal monthlyRate, Long lineItemId,
                             String poNumber, String projectName, String lineNumber, String lineDescription,
                             String vacatedByEmployeeId, String vacatedByName, LocalDate availableFrom,
                             String filledByEmployeeId, String filledByName, LocalDate filledAt, String currency) {}

    public record EmployeeDetail(Long id, String employeeId, String fullName, String email, String phone, String role,
                                 LocalDate hireDate, LocalDate lastWorkingDay, String status, BigDecimal monthlySalary,
                                 String skills, Integer experienceYears, Boolean replacementRequested,
                                 AssignmentDto currentAssignment, List<AssignmentDto> poHistory,
                                 List<VacancyDto> vacanciesCreated) {}

    public record LifecycleChange(EmployeeDetail employee, VacancyDto vacancyCreated, List<String> messages) {}
}
