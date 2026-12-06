package com.poms.service;

import com.poms.domain.*;
import com.poms.repository.PoAssignmentRepository;
import com.poms.repository.VacantPositionRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * "Needs action" list: people and open vacancies still sitting on a PO that is closed, has passed its end date,
 * or ends within the next {@link #SOON_DAYS} days. Each person must be re-allocated or given a last working day.
 */
@Service
public class ActionService {

    public static final int SOON_DAYS = 30;

    /** reason: PO_CLOSED, PO_EXPIRED or PO_ENDING_SOON. kind: EMPLOYEE or VACANCY. */
    public record ActionItem(String kind, String reason, Long employeePk, String employeeId, String name, String employeeStatus,
                             LocalDate lastWorkingDay, Long vacancyId, Long poId, String poNumber, String poStatus,
                             LocalDate poEndDate, long daysLeft, String projectName, Long lineItemId, String lineNumber,
                             String lineDescription, LocalDate assignedSince, BigDecimal monthlyRate, String currency) {}

    /**
     * A PO line whose remaining budget can't carry the coming months at the current people's rates.
     * reason: LINE_CANT_COVER_NEXT_MONTH (red) or LINE_RUNNING_OUT (next month covered, the month after isn't).
     */
    public record LineAlert(String reason, Long poId, String poNumber, String projectName, String spocName, Long lineItemId,
                            String lineNumber, String description, String currency, BigDecimal lineRate, BigDecimal headcount,
                            BigDecimal budget, BigDecimal billedThroughThisMonth, BigDecimal leftAfterThisMonth,
                            String nextMonth, BigDecimal nextMonthNeed, BigDecimal shortfall, BigDecimal monthlyBilling,
                            double monthsCovered, List<String> people) {}

    /** Someone who has joined (hire date reached) but still has a system-made Employee ID. */
    public record NewIdItem(Long employeePk, String employeeId, String name, String role, LocalDate hireDate,
                            String projectName, String poNumber) {}

    /** An open position opened before its PO arrived: needs a PO line before anyone can be hired and billed on it. */
    public record NoPoItem(Long vacancyId, String role, Long projectId, String projectName, LocalDate availableFrom,
                           LocalDate openedOn, long daysWaiting, BigDecimal monthlyRate, String notes) {}

    public record ActionSummary(int closed, int expired, int endingSoon, List<ActionItem> items,
                                int linesShort, int linesLow, List<LineAlert> lines, List<NewIdItem> newIds,
                                List<NoPoItem> noPo) {}

    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final ClockService clock;
    private final com.poms.repository.PurchaseOrderRepository orders;
    private final com.poms.repository.EmployeeRepository employees;
    private final CostSplitService costSplits;

    public ActionService(PoAssignmentRepository assignments, VacantPositionRepository vacancies, ClockService clock,
                         com.poms.repository.PurchaseOrderRepository orders, com.poms.repository.EmployeeRepository employees,
                         CostSplitService costSplits) {
        this.costSplits = costSplits;
        this.assignments = assignments; this.vacancies = vacancies; this.clock = clock; this.orders = orders; this.employees = employees;
    }

    /** Joined people (hire date reached, still working) whose Employee ID was made up by the system. */
    private List<NewIdItem> newIds(LocalDate today) {
        java.util.Map<Long, PoAssignment> current = new java.util.HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails()) if (a.isActive()) current.putIfAbsent(a.getEmployee().getId(), a);
        return employees.findAll().stream()
                .filter(e -> e.isSystemEmployeeId() && e.getStatus() != EmployeeStatus.RESIGNED && !e.getHireDate().isAfter(today))
                .sorted(Comparator.comparing(Employee::getHireDate).thenComparing(Employee::getFullName))
                .map(e -> {
                    PoAssignment a = current.get(e.getId());
                    return new NewIdItem(e.getId(), e.getEmployeeId(), e.getFullName(), e.getRole(), e.getHireDate(),
                            a == null ? null : a.effectiveProject().getName(), a == null ? null : a.getLineItem().getPurchaseOrder().getPoNumber());
                }).toList();
    }

    /**
     * Line budget check: budget left after this month (budget minus everything billed up to the end of this month)
     * against what the people on the line will be billed next month and the month after (same pro-rata rules as the
     * invoice, so leavers and PO ends are taken into account).
     */
    private List<LineAlert> lineAlerts(Long poId, LocalDate today) {
        java.time.YearMonth thisMonth = java.time.YearMonth.from(today), next = thisMonth.plusMonths(1), after = next.plusMonths(1);
        // what each line bills: its own people, less what cost splits move elsewhere, plus what they move here
        class Need { BigDecimal billed = BigDecimal.ZERO, next = BigDecimal.ZERO, after = BigDecimal.ZERO, monthly = BigDecimal.ZERO;
                     final java.util.LinkedHashSet<String> people = new java.util.LinkedHashSet<>(); }
        java.util.Map<Long, Need> byLine = new java.util.HashMap<>();
        CostSplitService.Plan plan = costSplits.plan();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            Employee e = a.getEmployee();
            PurchaseOrder own = a.getLineItem().getPurchaseOrder();
            LocalDate from = ProRata.billingStart(a.getStartDate(), own.getStartDate());
            LocalDate to = ProRata.minOpen(ProRata.minOpen(a.getEndDate(), e.getLastWorkingDay()), own.getEndDate());
            for (CostSplitService.Charge c : plan.charges(a, from, to)) {
                Need need = byLine.computeIfAbsent(c.line().getId(), k -> new Need());
                need.billed = need.billed.add(ProRata.amountBetween(c.rate(), c.from(), ProRata.minOpen(c.to(), thisMonth.atEndOfMonth())));
                BigDecimal n = ProRata.amountBetween(c.rate(), ProRata.max(c.from(), next.atDay(1)), ProRata.minOpen(c.to(), next.atEndOfMonth()));
                need.next = need.next.add(n);
                need.after = need.after.add(ProRata.amountBetween(c.rate(), ProRata.max(c.from(), after.atDay(1)), ProRata.minOpen(c.to(), after.atEndOfMonth())));
                if (a.isActive() && n.signum() > 0) need.people.add(e.getEmployeeId() + " " + e.getFullName());
            }
            if (a.isActive())
                for (CostSplitService.Charge c : plan.today(a, today)) {
                    Need need = byLine.computeIfAbsent(c.line().getId(), k -> new Need());
                    need.monthly = need.monthly.add(c.rate());
                }
        }
        List<LineAlert> out = new ArrayList<>();
        for (PurchaseOrder po : orders.findAllWithDetails()) {
            if (po.getStatus() != PoStatus.ACTIVE || (poId != null && !po.getId().equals(poId))) continue;
            for (PoLineItem li : po.getLineItems()) {
                Need need = byLine.getOrDefault(li.getId(), new Need());
                BigDecimal billed = need.billed, needNext = need.next, needAfter = need.after, monthly = need.monthly;
                List<String> people = new ArrayList<>(need.people);
                if (needNext.signum() == 0 && needAfter.signum() == 0) continue;   // nobody billed in the coming months
                BigDecimal left = li.getAllocatedAmount().subtract(billed);
                String reason;
                if (left.compareTo(needNext) < 0) reason = "LINE_CANT_COVER_NEXT_MONTH";
                else if (needAfter.signum() > 0 && left.subtract(needNext).compareTo(needAfter) < 0) reason = "LINE_RUNNING_OUT";
                else continue;
                BigDecimal shortfall = reason.equals("LINE_CANT_COVER_NEXT_MONTH") ? needNext.subtract(left) : needNext.add(needAfter).subtract(left);
                double covered = monthly.signum() == 0 ? 0 : Math.max(0, left.divide(monthly, 2, java.math.RoundingMode.HALF_UP).doubleValue());
                out.add(new LineAlert(reason, po.getId(), po.getPoNumber(), po.getProject().getName(), po.getSpocName(), li.getId(),
                        li.getLineNumber(), li.getDescription(), po.getCurrency(), li.getMonthlyRate(), li.getHeadcount(),
                        li.getAllocatedAmount(), billed.setScale(2, java.math.RoundingMode.HALF_UP), left.setScale(2, java.math.RoundingMode.HALF_UP),
                        next.toString(), needNext.setScale(2, java.math.RoundingMode.HALF_UP), shortfall.setScale(2, java.math.RoundingMode.HALF_UP),
                        monthly, covered, people));
            }
        }
        out.sort(Comparator.comparing((LineAlert l) -> l.reason().equals("LINE_CANT_COVER_NEXT_MONTH") ? 0 : 1)
                .thenComparing(LineAlert::shortfall, Comparator.reverseOrder()));
        return out;
    }

    @Transactional(readOnly = true)
    public ActionSummary list(Long poId) {
        LocalDate today = clock.today();
        List<ActionItem> items = new ArrayList<>();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            if (!a.isActive()) continue;
            Employee e = a.getEmployee();
            if (e.getStatus() == EmployeeStatus.RESIGNED) continue;
            PurchaseOrder po = a.getLineItem().getPurchaseOrder();
            if (poId != null && !po.getId().equals(poId)) continue;
            String reason = reason(po, today);
            if (reason == null) continue;
            // Already handled: leaving on or before the PO ends (for an open PO).
            if (po.getStatus() == PoStatus.ACTIVE && e.getLastWorkingDay() != null && !e.getLastWorkingDay().isAfter(po.getEndDate())) continue;
            PoLineItem li = a.getLineItem();
            items.add(new ActionItem("EMPLOYEE", reason, e.getId(), e.getEmployeeId(), e.getFullName(), e.getStatus().name(),
                    e.getLastWorkingDay(), null, po.getId(), po.getPoNumber(), po.getStatus().name(), po.getEndDate(),
                    ChronoUnit.DAYS.between(today, po.getEndDate()), a.effectiveProject().getName(), li.getId(), li.getLineNumber(),
                    li.getDescription(), a.getStartDate(), a.getMonthlyRate(), po.getCurrency()));
        }
        for (VacantPosition v : vacancies.findAllWithDetails()) {
            if (v.getStatus() != VacancyStatus.OPEN || !v.hasPo()) continue; // PO missing: listed in noPo
            PurchaseOrder po = v.getLineItem().getPurchaseOrder();
            if (poId != null && !po.getId().equals(poId)) continue;
            String reason = reason(po, today);
            if (reason == null || reason.equals("PO_ENDING_SOON")) continue; // a vacancy only needs action once the PO is over
            PoLineItem li = v.getLineItem();
            items.add(new ActionItem("VACANCY", reason, null, null, v.getRole(), "OPEN", null, v.getId(), po.getId(), po.getPoNumber(),
                    po.getStatus().name(), po.getEndDate(), ChronoUnit.DAYS.between(today, po.getEndDate()),
                    v.effectiveProject().getName(), li.getId(), li.getLineNumber(), li.getDescription(), null,
                    v.getMonthlyRate(), po.getCurrency()));
        }
        items.sort(Comparator.comparing((ActionItem i) -> order(i.reason())).thenComparing(ActionItem::poNumber)
                .thenComparing(i -> i.name() == null ? "" : i.name()));
        List<LineAlert> lines = lineAlerts(poId, today);
        return new ActionSummary(
                (int) items.stream().filter(i -> i.reason().equals("PO_CLOSED")).count(),
                (int) items.stream().filter(i -> i.reason().equals("PO_EXPIRED")).count(),
                (int) items.stream().filter(i -> i.reason().equals("PO_ENDING_SOON")).count(), items,
                (int) lines.stream().filter(l -> l.reason().equals("LINE_CANT_COVER_NEXT_MONTH")).count(),
                (int) lines.stream().filter(l -> l.reason().equals("LINE_RUNNING_OUT")).count(), lines,
                poId == null ? newIds(today) : List.of(),
                poId == null ? noPo(today) : List.of());
    }

    /** Open positions still waiting for a PO, longest waiting first. */
    private List<NoPoItem> noPo(LocalDate today) {
        List<NoPoItem> out = new ArrayList<>();
        for (VacantPosition v : vacancies.findAllWithDetails()) {
            if (v.getStatus() != VacancyStatus.OPEN || v.hasPo()) continue;
            Project p = v.effectiveProject();
            LocalDate opened = v.getCreatedAt().atZone(java.time.ZoneId.systemDefault()).toLocalDate();
            out.add(new NoPoItem(v.getId(), v.getRole(), p == null ? null : p.getId(), p == null ? null : p.getName(),
                    v.getAvailableFrom(), opened, Math.max(0, ChronoUnit.DAYS.between(opened, today)), v.getMonthlyRate(), v.getNotes()));
        }
        out.sort(Comparator.comparing(NoPoItem::openedOn).thenComparing(NoPoItem::vacancyId));
        return out;
    }

    private static String reason(PurchaseOrder po, LocalDate today) {
        if (po.getStatus() == PoStatus.CLOSED) return "PO_CLOSED";
        if (po.getEndDate().isBefore(today)) return "PO_EXPIRED";
        if (!po.getEndDate().isAfter(today.plusDays(SOON_DAYS))) return "PO_ENDING_SOON";
        return null;
    }

    private static int order(String reason) {
        return switch (reason) { case "PO_CLOSED" -> 0; case "PO_EXPIRED" -> 1; default -> 2; };
    }
}
