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

    public record ActionSummary(int closed, int expired, int endingSoon, List<ActionItem> items) {}

    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final ClockService clock;

    public ActionService(PoAssignmentRepository assignments, VacantPositionRepository vacancies, ClockService clock) {
        this.assignments = assignments; this.vacancies = vacancies; this.clock = clock;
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
            if (v.getStatus() != VacancyStatus.OPEN) continue;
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
        return new ActionSummary(
                (int) items.stream().filter(i -> i.reason().equals("PO_CLOSED")).count(),
                (int) items.stream().filter(i -> i.reason().equals("PO_EXPIRED")).count(),
                (int) items.stream().filter(i -> i.reason().equals("PO_ENDING_SOON")).count(), items);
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
