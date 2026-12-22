package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.EmployeeRepository;
import com.poms.repository.EmploymentPeriodRepository;
import com.poms.repository.PoAssignmentRepository;
import com.poms.security.Access;
import com.poms.web.dto.EmployeeDtos.EmployeeDetail;
import com.poms.web.dto.EmployeeDtos.TransferRequest;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Re-hire: someone who resigned or whose contract ended comes back on the same profile. Their earlier period (hire
 * date, last working day, how and why they left) is kept as an {@link EmploymentPeriod} and their PO history stays as
 * it was; the profile starts again as a new hire from the new hire date, optionally on a PO line or an open vacancy.
 */
@Service
public class RehireService {

    /** New details for the new period; anything left empty keeps what they had. */
    public record RehireRequest(@NotNull(message = "The new hire date is required") LocalDate hireDate,
                                @Size(max = 50) String employeeId,
                                @Size(max = 255) String role,
                                @PositiveOrZero BigDecimal monthlySalary,
                                @PositiveOrZero BigDecimal positionBudget,
                                @Size(max = 100) String team,
                                /* where they start: a PO line with a free slot, or an open vacancy (e.g. a replacement); both empty = no PO yet */
                                Long lineItemId, Long vacancyId, Long projectId,
                                @Size(max = 500) String note,
                                /* the person they replace (e.g. picked on Add candidate); optional */
                                Long replacesEmployeeId, LocalDate replacedLastWorkingDay) {}

    public record PeriodDto(Long id, String employeeId, String role, LocalDate hireDate, LocalDate lastWorkingDay,
                            String exitType, String reason, LocalDate rehiredOn, String by) {}

    private final EmployeeRepository employees;
    private final PoAssignmentRepository assignments;
    private final EmploymentPeriodRepository periods;
    private final EmployeeService employeeService;
    private final ClockService clock;
    private final AuditService audit;

    public RehireService(EmployeeRepository employees, PoAssignmentRepository assignments, EmploymentPeriodRepository periods,
                         EmployeeService employeeService, ClockService clock, AuditService audit) {
        this.employees = employees; this.assignments = assignments; this.periods = periods;
        this.employeeService = employeeService; this.clock = clock; this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<PeriodDto> periods(Long employeePk) {
        return periods.findByEmployeeIdOrderByHireDateDesc(employeePk).stream()
                .map(p -> new PeriodDto(p.getId(), p.getEmployeeCode(), p.getRole(), p.getHireDate(), p.getLastWorkingDay(),
                        p.getExitType(), p.getReason(), p.getRehiredOn(), p.getCreatedBy())).toList();
    }

    /** Re-hire; a blacklisted person needs an approved request instead (see BlacklistService). */
    @Transactional
    public EmployeeDetail rehire(Long id, RehireRequest req) {
        Employee b = employees.findById(id).orElseThrow(() -> ApiException.notFound("Employee " + id + " not found."));
        if (b.isBlacklisted())
            throw ApiException.rule(b.getFullName() + " is blacklisted.", Map.of("blacklisted",
                    b.getFullName() + " (" + b.getEmployeeId() + ") is blacklisted: they can only be re-hired with an approved request."));
        return rehire(id, req, false);
    }

    /**
     * trusted = an approved request carried out by the approver: the requester's salary and budget are applied even if
     * the approver may not see them, and the blacklist does not stop it.
     */
    @Transactional
    public EmployeeDetail rehire(Long id, RehireRequest req, boolean trusted) {
        Employee e = employees.findById(id).orElseThrow(() -> ApiException.notFound("Employee " + id + " not found."));
        if (e.getStatus() != EmployeeStatus.RESIGNED)
            throw ApiException.rule("Only someone who has left can be re-hired.", Map.of("hireDate",
                    e.getEmployeeId() + " is " + e.statusLabel(clock.today()).toLowerCase().replace('_', ' ') + ": only resigned or contract-ended people can be re-hired."));
        LocalDate oldLwd = e.getLastWorkingDay();
        if (oldLwd != null && !req.hireDate().isAfter(oldLwd))
            throw ApiException.rule("The new hire date must be after they left.", Map.of("hireDate", "Their last working day was " + oldLwd + "."));
        // a new Employee ID: free, and not someone else's
        String newCode = Normalizer.isBlank(req.employeeId()) ? null : Normalizer.employeeId(req.employeeId());
        if (newCode != null && !newCode.equalsIgnoreCase(e.getEmployeeId())) {
            var clash = employeeService.checkUnique(newCode, null, null, e.getId()).conflicts().get("employeeId");
            if (clash != null) throw ApiException.conflict("Employee ID already used.", Map.of("employeeId", clash));
        }

        // 1. keep the earlier period
        periods.save(new EmploymentPeriod(e, req.hireDate(), AuditService.currentUser()));
        // 2. their old PO allocations end where they did, so nothing from the gap is ever billed, and a later
        //    date simulation never re-opens them ("LEFT" instead of "RESIGNED", which the daily job re-opens)
        for (PoAssignment a : com.poms.security.ClientVisibility.unrestricted(() -> assignments.findByEmployeeIdOrderByStartDateDesc(e.getId()))) {
            LocalDate end = a.getEndDate() != null ? a.getEndDate() : oldLwd;
            if (a.isActive() || a.getEndDate() == null || "RESIGNED".equals(a.getEndReason()))
                a.close(end != null ? end : req.hireDate().minusDays(1), "LEFT");
        }
        assignments.flush();

        // 3. a new hire from the new date
        List<String> changes = new ArrayList<>();
        String oldCode = e.getEmployeeId();
        if (newCode != null && !newCode.equalsIgnoreCase(oldCode)) {
            e.setEmployeeId(newCode);
            e.setSystemEmployeeId(false);
            changes.add("Employee ID " + oldCode + " → " + newCode);
        }
        if (!Normalizer.isBlank(req.role()) && !req.role().trim().equals(e.getRole())) {
            changes.add("title " + e.getRole() + " → " + req.role().trim());
            e.setRole(req.role().trim());
        }
        // the team is its own permission (an approved request carried out by the approver keeps what was asked)
        if (!Normalizer.isBlank(req.team()) && !req.team().trim().equals(e.getTeam()) && (trusted || com.poms.security.Access.can(com.poms.domain.Permission.TEAMS))) {
            changes.add("team → " + req.team().trim());
            e.setTeam(req.team().trim());
        }
        if (req.monthlySalary() != null && (trusted || Access.seesSalary()) && (e.getMonthlySalary() == null || e.getMonthlySalary().compareTo(req.monthlySalary()) != 0)) {
            e.setMonthlySalary(req.monthlySalary());
            changes.add("new salary");
        }
        if (req.positionBudget() != null && (trusted || Access.seesBudget()) && (e.getPositionBudget() == null || e.getPositionBudget().compareTo(req.positionBudget()) != 0)) {
            e.setPositionBudget(req.positionBudget());
            changes.add("new position budget");
        }
        LocalDate oldHire = e.getHireDate();
        String oldExit = e.isContractEnd() ? "contract ended" : "resigned";
        e.setHireDate(req.hireDate());
        e.setStatus(EmployeeStatus.HIRED);
        e.setLastWorkingDay(null);
        e.setResignedOn(null);
        e.setResignationReason(null);
        e.setResignationRecordedOn(null);
        e.setReplacementRequested(null);
        e.setExitType(null);
        e.setContractEndDate(EmployeeService.defaultContractEnd(req.hireDate(), clock.today()));
        if (!Normalizer.isBlank(req.note()))
            e.setNotes(Objects.requireNonNullElse(e.getNotes(), "").isBlank() ? req.note().trim() : e.getNotes() + "\n" + req.note().trim());
        employees.flush();

        audit.record("EMPLOYEE_REHIRED", "Employee", e.getId(), e.getEmployeeId(), e.getFullName() + " re-hired from " + req.hireDate()
                + " (earlier period " + oldHire + " → " + (oldLwd == null ? "?" : oldLwd) + ", " + oldExit + ")"
                + (changes.isEmpty() ? "; same details as before" : "; " + String.join(", ", changes)));

        // 4. where they start: through the normal allocation (free slot check, vacancy filled, its notifications)
        if (req.lineItemId() != null || req.vacancyId() != null)
            employeeService.transfer(e.getId(), new TransferRequest(req.lineItemId(), req.vacancyId(), req.projectId(),
                    req.hireDate(), false, null, "Re-hired", null, null));
        // 5. who they replace (picked on Add candidate)
        if (req.replacesEmployeeId() != null)
            employeeService.setReplaces(e.getId(), new com.poms.web.dto.EmployeeDtos.ReplacesRequest(req.replacesEmployeeId(), req.replacedLastWorkingDay()));
        return employeeService.get(e.getId());
    }
}
