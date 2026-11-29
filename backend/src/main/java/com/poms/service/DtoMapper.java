package com.poms.service;

import com.poms.domain.*;
import com.poms.web.dto.EmployeeDtos.*;

import java.util.List;

/** Entity -> DTO conversions (kept out of controllers and entities). */
public final class DtoMapper {
    private DtoMapper() {}

    public static AssignmentDto assignment(PoAssignment a) {
        if (a == null) return null;
        PoLineItem li = a.getLineItem();
        PurchaseOrder po = li.getPurchaseOrder();
        return new AssignmentDto(a.getId(), li.getId(), po.getPoNumber(), a.effectiveProject().getName(), li.getLineNumber(),
                li.getDescription(), a.getStartDate(), a.getEndDate(), a.getMonthlyRate(), a.isActive(), a.getEndReason(), po.getCurrency());
    }

    public static VacancyDto vacancy(VacantPosition v) {
        if (v == null) return null;
        PoLineItem li = v.getLineItem();
        PurchaseOrder po = li.getPurchaseOrder();
        Employee from = v.getVacatedBy();
        Employee by = v.getFilledBy();
        return new VacancyDto(v.getId(), v.getStatus().name(), v.getRole(), v.getMonthlyRate(), li.getId(),
                po.getPoNumber(), v.effectiveProject().getName(), li.getLineNumber(), li.getDescription(),
                from == null ? null : from.getEmployeeId(), from == null ? null : from.getFullName(),
                v.getAvailableFrom(),
                by == null ? null : by.getEmployeeId(), by == null ? null : by.getFullName(), v.getFilledAt(), po.getCurrency(),
                v.getPositionBudget(), v.getNotes(), v.effectiveProject().getId());
    }

    public static EmployeeSummary summary(Employee e, PoAssignment current, java.time.LocalDate today) {
        PoLineItem li = current == null ? null : current.getLineItem();
        PurchaseOrder po = li == null ? null : li.getPurchaseOrder();
        return new EmployeeSummary(e.getId(), e.getEmployeeId(), e.getFullName(), e.getEmail(), e.getPhone(), e.getRole(),
                e.getHireDate(), e.getLastWorkingDay(), e.displayStatus(today),
                po == null ? null : po.getPoNumber(), li == null ? null : li.getLineNumber(),
                current == null ? null : current.effectiveProject().getName(), current == null ? null : current.getMonthlyRate(), po == null ? null : po.getCurrency(),
                e.getShortName(), e.getTeam(), e.getPositionBudget(), e.getMonthlySalary(), li == null ? null : li.getId(), e.getContractEndDate(), e.isSystemEmployeeId());
    }

    public static EmployeeDetail detail(Employee e, List<PoAssignment> assignments, List<VacantPosition> vacancies, java.time.LocalDate today) {
        PoAssignment current = assignments.stream().filter(PoAssignment::isActive).findFirst().orElse(null);
        List<AssignmentDto> history = assignments.stream().filter(a -> !a.isActive()).map(DtoMapper::assignment).toList();
        return new EmployeeDetail(e.getId(), e.getEmployeeId(), e.getFullName(), e.getEmail(), e.getPhone(), e.getRole(),
                e.getHireDate(), e.getLastWorkingDay(), e.displayStatus(today), e.getMonthlySalary(), e.getSkills(),
                e.getExperienceYears(), e.getReplacementRequested(), assignment(current), history,
                vacancies.stream().map(DtoMapper::vacancy).toList(),
                e.getShortName(), e.getTeam(), e.getRecruiter(), e.getNoticePeriod(), e.getPositionBudget(),
                e.getResignationReason(), e.getResignedOn(), e.getNotes(), e.getContractEndDate(), e.isSystemEmployeeId());
    }
}
