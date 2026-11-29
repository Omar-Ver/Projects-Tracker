package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.web.dto.InvoiceDtos.InvoiceLineDto;
import com.poms.web.dto.RewardDtos.RewardDto;
import com.poms.web.dto.RewardDtos.RewardRequest;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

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

    public RewardService(EmployeeRewardRepository rewards, EmployeeRepository employees, PoLineItemRepository lineItems,
                         PoAssignmentRepository assignments, InvoiceRepository invoices, AuditService audit) {
        this.rewards = rewards; this.employees = employees; this.lineItems = lineItems;
        this.assignments = assignments; this.invoices = invoices; this.audit = audit;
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
        if (po.getStartDate().isAfter(to) || po.getEndDate().isBefore(from))
            throw ApiException.rule("Month outside the PO period.", Map.of("month",
                    "PO " + po.getPoNumber() + " runs " + po.getStartDate() + " to " + po.getEndDate() + "; pick a month inside it."));
        if (e.getHireDate().isAfter(to))
            throw ApiException.rule("Before the hire date.", Map.of("month", e.getFullName() + " joins on " + e.getHireDate() + "."));
        if (e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(from))
            throw ApiException.rule("After the last working day.", Map.of("month", e.getFullName() + " left on " + e.getLastWorkingDay() + "."));
        EmployeeReward r = rewards.save(new EmployeeReward(e, li, month, req.amount().setScale(2, RoundingMode.HALF_UP),
                blank(req.reference()), blank(req.note()), currentUser()));
        audit.record("REWARD_ADDED", "Employee", e.getId(), e.getEmployeeId(), "One-time reward " + r.getAmount() + " " + po.getCurrency()
                + " on " + po.getPoNumber() + " / line " + li.getLineNumber() + " for " + month
                + (r.getReference() == null ? "" : ", ref " + r.getReference()));
        audit.record("REWARD_ADDED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + li.getLineNumber(),
                e.getEmployeeId() + " " + e.getFullName() + ": one-time reward " + r.getAmount() + " for " + month);
        return dto(r);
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
        for (EmployeeReward r : rewards.findByBillingYearAndBillingMonth(month.getYear(), month.getMonthValue())) {
            PoLineItem li = r.getLineItem();
            PurchaseOrder po = li.getPurchaseOrder();
            Project project = projectOf(r);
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
        Long poId = r.getLineItem().getPurchaseOrder().getId();
        return assignments.findByEmployeeIdOrderByStartDateDesc(r.getEmployee().getId()).stream()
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
