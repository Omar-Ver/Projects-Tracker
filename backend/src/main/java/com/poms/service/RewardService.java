package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.web.dto.InvoiceDtos.InvoiceLineDto;
import com.poms.web.dto.RewardDtos.MonthTotal;
import com.poms.web.dto.RewardDtos.RewardDto;
import com.poms.web.dto.RewardDtos.RewardRequest;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * One-time rewards. A reward is billed once, as its own line, on the invoice of its billing month, against the
 * chosen PO line item (that PO's number and currency). It is kept after billing and can only be deleted while no
 * issued invoice contains it.
 */
@Service
public class RewardService {

    private final EmployeeRewardRepository rewards;
    private final EmployeeRepository employees;
    private final PoLineItemRepository lineItems;
    private final PoAssignmentRepository assignments;
    private final InvoiceRepository invoices;
    private final AuditService audit;
    private final ClockService clock;
    private final com.poms.repository.PurchaseOrderRepository orders;

    public RewardService(EmployeeRewardRepository rewards, EmployeeRepository employees, PoLineItemRepository lineItems,
                         PoAssignmentRepository assignments, InvoiceRepository invoices, AuditService audit, ClockService clock,
                         com.poms.repository.PurchaseOrderRepository orders) {
        this.orders = orders;
        this.rewards = rewards; this.employees = employees; this.lineItems = lineItems;
        this.assignments = assignments; this.invoices = invoices; this.audit = audit; this.clock = clock;
    }

    public record Billable(PurchaseOrder po, Project project, InvoiceLineDto line) {}

    /** Every reward, newest billing month first (the Rewards page). */
    @Transactional(readOnly = true)
    public List<RewardDto> listAll() {
        return rewards.findAll(org.springframework.data.domain.Sort.by(org.springframework.data.domain.Sort.Order.desc("billingYear"),
                org.springframework.data.domain.Sort.Order.desc("billingMonth"), org.springframework.data.domain.Sort.Order.desc("id")))
                .stream().map(this::dto).toList();
    }

    @Transactional(readOnly = true)
    public List<RewardDto> list(Long employeePk) {
        return rewards.findByEmployeeIdOrderByBillingYearDescBillingMonthDescIdDesc(employeePk).stream().map(this::dto).toList();
    }

    @Transactional
    public RewardDto create(Long employeePk, RewardRequest req) {
        Employee e = employees.findById(employeePk).orElseThrow(() -> ApiException.notFound("Employee " + employeePk + " not found."));
        PoLineItem li = lineItems.findById(req.lineItemId()).orElseThrow(() -> ApiException.rule("PO line item not found.",
                Map.of("lineItemId", "Select a line item of the PO.")));
        PurchaseOrder po = li.getPurchaseOrder();
        YearMonth month = YearMonth.parse(req.month());
        LocalDate from = month.atDay(1), to = month.atEndOfMonth();
        if (po.getStartDate().isAfter(to))
            throw ApiException.rule("Month before the PO starts.", Map.of("month",
                    "PO " + po.getPoNumber() + " starts on " + po.getStartDate() + "; pick that month or a later one."));
        // after the PO ended (or on a closed PO): allowed once the user confirms, and the reward says so in its note
        String afterEnd = afterPoEnd(po, from);
        if (afterEnd != null && !Boolean.TRUE.equals(req.afterPoEnd()))
        {
            Map<String, String> info = new java.util.LinkedHashMap<>();
            info.put("afterPoEnd", afterEnd);
            // the following PO of the same project that covers the month: charge it there instead?
            PoLineItem next = followingLine(po, li, month);
            if (next != null) {
                info.put("nextLineItemId", String.valueOf(next.getId()));
                info.put("nextPoId", String.valueOf(next.getPurchaseOrder().getId()));
                info.put("nextLine", next.getPurchaseOrder().getPoNumber() + " / line " + next.getLineNumber() + " · " + next.getDescription());
            }
            throw ApiException.conflict("This reward is after the PO ended. Add it anyway?", info);
        }
        if (e.getHireDate().isAfter(to))
            throw ApiException.rule("Before the hire date.", Map.of("month", e.getFullName() + " joins on " + e.getHireDate() + "."));
        if (e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(from))
            throw ApiException.rule("After the last working day.", Map.of("month", e.getFullName() + " left on " + e.getLastWorkingDay() + "."));
        String note = blank(req.note());
        if (afterEnd != null) {
            String auto = afterEnd + " Added after the PO end, confirmed by " + currentUser() + ".";
            note = note == null ? auto : note + " | " + auto;
            if (note.length() > 500) note = note.substring(0, 500);
        }
        // charged on the following PO's line instead of the one on the PO that ended: say so on the reward and in both POs' history
        PoLineItem movedFrom = req.movedFromLineItemId() == null || req.movedFromLineItemId().equals(li.getId()) ? null
                : lineItems.findById(req.movedFromLineItemId()).orElse(null);
        String kind = blank(req.chargeKind());
        if (movedFrom != null) {
            PurchaseOrder old = movedFrom.getPurchaseOrder();
            String auto = (kind == null ? "Charge" : kind) + " charged to " + po.getPoNumber() + " / line " + li.getLineNumber()
                    + " because " + old.getPoNumber() + " / line " + movedFrom.getLineNumber() + " had ended"
                    + (old.getEndDate() == null ? "" : " (" + old.getEndDate() + ")") + "; confirmed by " + currentUser() + ".";
            note = note == null ? auto : note + " | " + auto;
            if (note.length() > 500) note = note.substring(0, 500);
        } else if (kind != null) {
            note = note == null ? kind : kind + " | " + note;
            if (note.length() > 500) note = note.substring(0, 500);
        }
        EmployeeReward r = rewards.save(new EmployeeReward(e, li, month, req.amount().setScale(2, RoundingMode.HALF_UP),
                blank(req.reference()), note, currentUser()));
        audit.record("REWARD_ADDED", "Employee", e.getId(), e.getEmployeeId(), "One-time reward " + r.getAmount() + " " + po.getCurrency()
                + " on " + po.getPoNumber() + " / line " + li.getLineNumber() + " for " + month
                + (r.getReference() == null ? "" : ", ref " + r.getReference()));
        audit.record("REWARD_ADDED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + li.getLineNumber(),
                e.getEmployeeId() + " " + e.getFullName() + ": one-time reward " + r.getAmount() + " for " + month);
        if (movedFrom != null) {
            PurchaseOrder old = movedFrom.getPurchaseOrder();
            audit.record("REWARD_MOVED_TO_NEXT_PO", "PurchaseOrder", old.getId(), old.getPoNumber() + " / line " + movedFrom.getLineNumber(),
                    e.getEmployeeId() + " " + e.getFullName() + ": " + (kind == null ? "charge" : kind.toLowerCase(java.util.Locale.ROOT)) + " " + r.getAmount()
                    + " for " + month + " charged to " + po.getPoNumber() + " / line " + li.getLineNumber() + " (this PO had ended)");
            audit.record("REWARD_MOVED_TO_NEXT_PO", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + li.getLineNumber(),
                    e.getEmployeeId() + " " + e.getFullName() + ": " + (kind == null ? "charge" : kind.toLowerCase(java.util.Locale.ROOT)) + " " + r.getAmount()
                    + " for " + month + " deducted from this line, moved from " + old.getPoNumber() + " / line " + movedFrom.getLineNumber() + " (ended)");
        }
        return dto(r);
    }


    /**
     * The line to charge instead when a PO has ended: an open (not closed) PO of the same project, other than this one,
     * whose period covers the billing month; on it, the same line number, else the same description, else its first line.
     */
    private PoLineItem followingLine(PurchaseOrder po, PoLineItem li, YearMonth month) {
        LocalDate from = month.atDay(1), to = month.atEndOfMonth();
        return orders.findAllWithDetails().stream()
                .filter(p -> !p.getId().equals(po.getId()) && p.getStatus() != PoStatus.CLOSED
                        && p.getProject().getId().equals(po.getProject().getId())
                        && !p.getStartDate().isAfter(to) && (p.getEndDate() == null || !p.getEndDate().isBefore(from))
                        && !p.getLineItems().isEmpty())
                .sorted(java.util.Comparator.comparing(PurchaseOrder::getStartDate))
                .map(p -> p.getLineItems().stream().filter(x -> x.getLineNumber().equalsIgnoreCase(li.getLineNumber())).findFirst()
                        .or(() -> p.getLineItems().stream().filter(x -> x.getDescription() != null && x.getDescription().equalsIgnoreCase(li.getDescription())).findFirst())
                        .orElse(p.getLineItems().get(0)))
                .findFirst().orElse(null);
    }
    /** Why this reward is "after the PO": the PO is closed, has ended, or the billing month starts after its end date. Null if none. */
    private String afterPoEnd(PurchaseOrder po, LocalDate monthStart) {
        if (po.getStatus() == PoStatus.CLOSED) return "PO " + po.getPoNumber() + " is closed.";
        if (po.getEndDate() != null && po.getEndDate().isBefore(monthStart))
            return "PO " + po.getPoNumber() + " ended on " + po.getEndDate() + ", before this billing month.";
        if ("ENDED".equals(po.displayStatus(clock.today()))) return "PO " + po.getPoNumber() + " ended on " + po.getEndDate() + ".";
        return null;
    }

    /**
     * The person's total for a month, shown before a reward is added: what their PO line(s) bill for the days they are on
     * them (pro-rata, within the PO dates and up to their last working day) plus the rewards already on that month.
     */
    @Transactional(readOnly = true)
    public MonthTotal monthTotal(Long employeePk, String monthText) {
        Employee e = employees.findById(employeePk).orElseThrow(() -> ApiException.notFound("Employee " + employeePk + " not found."));
        YearMonth month = YearMonth.parse(monthText);
        BigDecimal billing = BigDecimal.ZERO, given = BigDecimal.ZERO;
        String currency = null;
        for (PoAssignment a : assignments.findByEmployeeIdOrderByStartDateDesc(e.getId())) {
            PurchaseOrder po = a.getLineItem().getPurchaseOrder();
            LocalDate from = ProRata.max(ProRata.billingStart(a.getStartDate(), po.getStartDate()), e.getHireDate());
            LocalDate to = a.billableUntil();
            ProRata.Window w = from == null ? null : ProRata.window(month, from, to);
            if (w == null || a.getMonthlyRate() == null) continue;
            billing = billing.add(ProRata.amount(a.getMonthlyRate(), w.activeDays(), w.totalDays()));
            if (currency == null) currency = po.getCurrency();
        }
        for (EmployeeReward r : rewards.findByEmployeeIdOrderByBillingYearDescBillingMonthDescIdDesc(e.getId())) {
            if (r.getBillingYear() != month.getYear() || r.getBillingMonth() != month.getMonthValue()) continue;
            given = given.add(r.getAmount());
            if (currency == null) currency = r.getLineItem().getPurchaseOrder().getCurrency();
        }
        BigDecimal salary = com.poms.security.Access.seesSalary() ? e.getMonthlySalary() : null;
        return new MonthTotal(month.toString(), currency, billing.setScale(2, RoundingMode.HALF_UP), given.setScale(2, RoundingMode.HALF_UP), salary);
    }

    @Transactional
    public void delete(Long employeePk, Long rewardId) {
        EmployeeReward r = rewards.findById(rewardId).filter(x -> x.getEmployee().getId().equals(employeePk))
                .orElseThrow(() -> ApiException.notFound("Reward not found."));
        List<String> billed = invoices.findNumbersByRewardId(rewardId);
        if (!billed.isEmpty())
            throw ApiException.rule("This reward is on issued invoice(s) " + String.join(", ", billed) + ". Delete those invoices first.");
        rewards.delete(r);
        audit.record("REWARD_DELETED", "Employee", employeePk, r.getEmployee().getEmployeeId(),
                "One-time reward " + r.getAmount() + " for " + r.getMonth() + " on "
                        + r.getLineItem().getPurchaseOrder().getPoNumber() + " removed");
    }

    /** Invoice lines for every reward billed in this month; the invoice applies its own project / PO filters. */
    @Transactional(readOnly = true)
    public List<Billable> billable(YearMonth month) {
        List<Billable> out = new ArrayList<>();
        List<EmployeeReward> granted = rewards.findAll().stream().filter(r -> r.getBillingYear() == month.getYear() && r.getBillingMonth() == month.getMonthValue()).toList();
        if (granted.isEmpty()) return out;
        // everyone's PO work in one read, not one per reward: this runs for each month of the Dashboard's year
        java.util.Map<Long, List<PoAssignment>> work = assignments.findAllWithDetails().stream()
                .sorted(java.util.Comparator.comparing(PoAssignment::getStartDate).reversed())
                .collect(java.util.stream.Collectors.groupingBy(a -> a.getEmployee().getId()));
        for (EmployeeReward r : granted) {
            PoLineItem li = r.getLineItem();
            PurchaseOrder po = li.getPurchaseOrder();
            Project project = projectOf(r, work.getOrDefault(r.getEmployee().getId(), List.of()));
            Employee e = r.getEmployee();
            String note = "One-time reward" + (r.getReference() == null ? "" : " · ref " + r.getReference())
                    + (r.getNote() == null ? "" : " · " + r.getNote());
            out.add(new Billable(po, project, new InvoiceLineDto(po.getPoNumber(), project.getName(), li.getLineNumber(),
                    li.getDescription(), e.getEmployeeId(), e.getFullName(), month.atDay(1), month.atEndOfMonth(),
                    0, month.lengthOfMonth(), r.getAmount(), r.getAmount(), false, note, po.getCurrency(), "REWARD", r.getId())));
        }
        return out;
    }

    /** The person's own project on that PO (shared POs), otherwise the PO's project. */
    private Project projectOf(EmployeeReward r) {
        return projectOf(r, assignments.findByEmployeeIdOrderByStartDateDesc(r.getEmployee().getId()));
    }

    /** @param work the person's PO work, latest first */
    private static Project projectOf(EmployeeReward r, List<PoAssignment> work) {
        Long poId = r.getLineItem().getPurchaseOrder().getId();
        return work.stream()
                .filter(a -> a.getLineItem().getPurchaseOrder().getId().equals(poId))
                .map(PoAssignment::effectiveProject).findFirst()
                .orElse(r.getLineItem().getPurchaseOrder().getProject());
    }

    private RewardDto dto(EmployeeReward r) {
        PoLineItem li = r.getLineItem();
        PurchaseOrder po = li.getPurchaseOrder();
        Employee e = r.getEmployee();
        return new RewardDto(r.getId(), e.getId(), e.getEmployeeId(), e.getFullName(), r.getBillingYear(), r.getBillingMonth(),
                r.getAmount(), po.getCurrency(), li.getId(), po.getPoNumber(), li.getLineNumber(), li.getDescription(),
                projectOf(r).getName(), r.getReference(), r.getNote(), r.getCreatedBy(), r.getCreatedAt(),
                invoices.findNumbersByRewardId(r.getId()));
    }

    private static String blank(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    private static String currentUser() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        return a == null ? null : a.getName();
    }
}
