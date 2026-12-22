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
        boolean price = com.poms.security.Access.seesUnitPrice();
        return new AssignmentDto(a.getId(), li.getId(), po.getPoNumber(), a.effectiveProject().getName(), li.getLineNumber(),
                li.getDescription(), a.getStartDate(), a.getEndDate(), price ? a.getMonthlyRate() : null, a.isActive(), a.getEndReason(), po.getCurrency(),
                po.getId(), price ? li.getMonthlyRate() : null, a.isBillPastPoEnd(), a.effectiveProject().getClientName(), po.getEndDate(), a.getPastEndUntil(), po.getStatus() == PoStatus.CLOSED);
    }

    public static VacancyDto vacancy(VacantPosition v, java.time.LocalDate today) {
        if (v == null) return null;
        PoLineItem li = v.getLineItem();
        PurchaseOrder po = li == null ? null : li.getPurchaseOrder();
        Employee from = v.getVacatedBy();
        Employee by = v.getFilledBy();
        Project p = v.effectiveProject();
        return new VacancyDto(v.getId(), v.getStatus().name(), v.getRole(), com.poms.security.Access.seesUnitPrice() ? v.getMonthlyRate() : null, li == null ? null : li.getId(),
                po == null ? null : po.getPoNumber(), p == null ? null : p.getName(), li == null ? null : li.getLineNumber(),
                li == null ? null : li.getDescription(),
                from == null ? null : from.getEmployeeId(), from == null ? null : from.getFullName(),
                v.getAvailableFrom(),
                by == null ? null : by.getEmployeeId(), by == null ? null : by.getFullName(), v.getFilledAt(),
                po == null ? null : po.getCurrency(),
                com.poms.security.Access.seesBudget() ? v.getPositionBudget() : null, v.getNotes(), p == null ? null : p.getId(), !v.hasPo(), v.getCreatedAt(),
                v.getCancelReason(), v.getCancelledAt(), v.getCancelledBy(),
                opened(v), daysOpen(v, today), v.heldDaysUntil(endOf(v, today)), v.getHoldSince(), v.getHoldReason(), v.getHeldBy(), v.getTeam(),
                v.getRequestedFor() == null ? null : v.getRequestedFor().getId(),
                v.getRequestedFor() == null ? null : v.getRequestedFor().getEmployeeId(),
                v.getRequestedFor() == null ? null : v.getRequestedFor().getFullName(),
                from == null ? null : from.getId(), by == null ? null : by.getId(), v.level());
    }

    /** The day the position was opened. */
    static java.time.LocalDate opened(VacantPosition v) {
        return v.getCreatedAt() == null ? null : java.time.LocalDate.ofInstant(v.getCreatedAt(), java.time.ZoneId.systemDefault());
    }

    /** Where the counters stop: the day it was filled or cancelled, else today. */
    static java.time.LocalDate endOf(VacantPosition v, java.time.LocalDate today) {
        java.time.LocalDate end = switch (v.getStatus()) {
            case FILLED -> v.getFilledAt();
            case CANCELLED -> v.getCancelledAt() == null ? null : java.time.LocalDate.ofInstant(v.getCancelledAt(), java.time.ZoneId.systemDefault());
            default -> null;
        };
        return end == null || (today != null && end.isAfter(today)) ? today : end;
    }

    /** Days since it was opened that it was open (time on hold left out). */
    static int daysOpen(VacantPosition v, java.time.LocalDate today) {
        java.time.LocalDate from = opened(v), to = endOf(v, today);
        if (from == null || to == null) return 0;
        long total = Math.max(0, java.time.temporal.ChronoUnit.DAYS.between(from, to));
        return (int) Math.max(0, total - v.heldDaysUntil(to));
    }

    public static EmployeeSummary summary(Employee e, PoAssignment current, java.time.LocalDate today) { return summary(e, current, today, null); }

    /** projectWithoutPo: the project of the position they filled before its PO arrived (shown while they have no PO line). */
    public static EmployeeSummary summary(Employee e, PoAssignment current, java.time.LocalDate today, String projectWithoutPo) {
        PoLineItem li = current == null ? null : current.getLineItem();
        PurchaseOrder po = li == null ? null : li.getPurchaseOrder();
        boolean sal = com.poms.security.Access.seesSalary(), bud = com.poms.security.Access.seesBudget(), con = com.poms.security.Access.seesContacts();
        boolean price = com.poms.security.Access.seesUnitPrice();
        return new EmployeeSummary(e.getId(), e.getEmployeeId(), e.getFullName(), con ? e.getEmail() : null, con ? e.getPhone() : null, e.getRole(),
                hire(e), e.getLastWorkingDay(), e.displayStatus(today),
                po == null ? null : po.getPoNumber(), li == null ? null : li.getLineNumber(),
                current == null ? projectWithoutPo : current.effectiveProject().getName(), current == null || !price ? null : current.getMonthlyRate(), po == null ? null : po.getCurrency(),
                e.getShortName(), e.getTeam(), bud ? e.getPositionBudget() : null, sal ? e.getMonthlySalary() : null, li == null ? null : li.getId(), e.getContractEndDate(), e.isSystemEmployeeId(),
                li == null || !price ? null : li.getMonthlyRate(), e.isContractEnd() ? Employee.CONTRACT_END : e.isDropped() ? Employee.DROPPED : null, missing(e, con, sal, bud), e.getSeniority(), e.isBlacklisted(), con ? e.getWorkEmail() : null, poState(current, today));
    }

    /** See EmployeeSummary.poState. */
    private static String poState(PoAssignment a, java.time.LocalDate today) {
        if (a == null) return null;
        PurchaseOrder po = a.getLineItem().getPurchaseOrder();
        if (po.getStatus() == PoStatus.CLOSED) return "CLOSED";
        if (po.getEndDate() == null || !po.getEndDate().isBefore(today)) return null;
        return a.getPastEndUntil() != null && !a.getPastEndUntil().isBefore(today) ? "CONTINUES" : "ENDED";
    }


    /** The main profile details still empty, among those the viewer may see (see EmployeeSummary.missing). Optional
     *  details (work e-mail, recruiter, notice period, experience, skills, notes) are not counted. Someone who dropped
     *  the offer never joins, so nothing (hiring date included) is asked for. */
    static java.util.List<String> missing(Employee e, boolean contacts, boolean salary, boolean budget) {
        java.util.List<String> out = new java.util.ArrayList<>();
        if (e.isDropped()) return out;
        if (e.isSystemEmployeeId()) out.add("EMPLOYEE_ID");
        if (e.isHireDatePending()) out.add("HIRE_DATE");
        if (contacts && blank(e.getEmail())) out.add("EMAIL");
        if (contacts && blank(e.getPhone())) out.add("PHONE");
        if (salary && e.getMonthlySalary() == null) out.add("SALARY");
        if (budget && e.getPositionBudget() == null) out.add("POSITION_BUDGET");
        // a contract end only matters while they work here
        if (e.getStatus() != com.poms.domain.EmployeeStatus.RESIGNED && e.getContractEndDate() == null) out.add("CONTRACT_END");
        if (blank(e.getTeam())) out.add("TEAM");
        return out;
    }

    private static boolean blank(String s) { return s == null || s.isBlank(); }
    /** The hiring date as shown: empty while it isn't known yet (a placeholder is stored). */
    static java.time.LocalDate hire(Employee e) { return e.isHireDatePending() ? null : e.getHireDate(); }
    public static EmployeeDetail detail(Employee e, List<PoAssignment> assignments, List<VacantPosition> vacancies, java.time.LocalDate today,
                                        List<com.poms.web.dto.EmployeeDtos.ReplacementStep> chain, com.poms.web.dto.EmployeeDtos.WaitingForPo waiting) {
        PoAssignment current = assignments.stream().filter(PoAssignment::isActive).findFirst().orElse(null);
        // the current PO card and the PO history log are each given on their own
        List<AssignmentDto> history = !com.poms.security.Access.can(com.poms.domain.Permission.SEE_PO_HISTORY) ? List.of()
                : assignments.stream().filter(a -> !a.isActive()).map(DtoMapper::assignment).toList();
        AssignmentDto shownCurrent = com.poms.security.Access.can(com.poms.domain.Permission.SEE_ACTIVE_PO) ? assignment(current) : null;
        boolean sal = com.poms.security.Access.seesSalary(), bud = com.poms.security.Access.seesBudget(), con = com.poms.security.Access.seesContacts();
        return new EmployeeDetail(e.getId(), e.getEmployeeId(), e.getFullName(), con ? e.getEmail() : null, con ? e.getPhone() : null, e.getRole(),
                hire(e), e.getLastWorkingDay(), e.displayStatus(today), sal ? e.getMonthlySalary() : null, e.getSkills(),
                e.getExperienceYears(), e.getReplacementRequested(), shownCurrent, history,
                vacancies.stream().map(v -> vacancy(v, today)).toList(),
                e.getShortName(), e.getTeam(), e.getRecruiter(), e.getNoticePeriod(), bud ? e.getPositionBudget() : null,
                e.getResignationReason(), e.getResignedOn(), e.getNotes(), e.getContractEndDate(), e.isSystemEmployeeId(),
                margin(current, e.getPositionBudget()), margin(current, e.getMonthlySalary()), chain, e.isContractEnd() ? Employee.CONTRACT_END : e.isDropped() ? Employee.DROPPED : null, e.getSeniority(),
                e.isBlacklisted(), e.isBlacklisted() && BlacklistService.seesReason() ? e.getBlacklistReason() : null,
                e.isBlacklisted() ? e.getBlacklistedBy() : null, e.isBlacklisted() ? e.getBlacklistedOn() : null, e.isHireDatePending(), con ? e.getWorkEmail() : null,
                com.poms.security.Access.can(com.poms.domain.Permission.SEE_ACTIVE_PO) ? waiting : null,
                com.poms.security.Access.can(com.poms.domain.Permission.SEE_EMPLOYEES) ? e.getLinkedin() : null, com.poms.security.Access.can(com.poms.domain.Permission.SEE_EMPLOYEES) ? e.getPictureAt() : null);
    }

    /** Unit price minus a cost, for roles that may see margins. */
    private static java.math.BigDecimal margin(PoAssignment current, java.math.BigDecimal cost) {
        if (!com.poms.security.Access.seesMargins() || current == null || current.getMonthlyRate() == null || cost == null) return null;
        return current.getMonthlyRate().subtract(cost);
    }
}
