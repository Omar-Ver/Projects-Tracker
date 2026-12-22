package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.security.Access;
import com.poms.web.dto.PoEndDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;
import java.util.stream.Collectors;

/**
 * A PO ended and the person is still working. Nothing is billed for them until someone confirms one of two things:
 * the same PO goes on being invoiced while its line has money (the PO keeps its end date), or they wait for the next PO
 * at a temporary price like anyone hired before their PO. When the money runs out they are asked about again.
 */
@Service
public class PoEndService {

    static final String CONTINUE = "CONTINUE", WAIT = "WAIT", PO_ENDED = "PO_ENDED";
    /** A cent of rounding is not an overrun (the same tolerance as the budget checks). */
    private static final BigDecimal CENTS = new BigDecimal("0.05");
    private static final int MAX_MONTHS = 36;

    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final InvoiceRepository invoices;
    private final EmployeeRepository employees;
    private final InvoiceService invoiceService;
    private final ClockService clock;
    private final AuditService audit;

    public PoEndService(PoAssignmentRepository assignments, VacantPositionRepository vacancies, InvoiceRepository invoices,
                        EmployeeRepository employees, InvoiceService invoiceService, ClockService clock, AuditService audit) {
        this.assignments = assignments; this.vacancies = vacancies; this.invoices = invoices; this.employees = employees;
        this.invoiceService = invoiceService; this.clock = clock; this.audit = audit;
    }

    /** Still on a PO line, but its billing ended before today and their last working day is later (or not set). */
    static boolean needsDecision(PoAssignment a, LocalDate today) {
        Employee e = a.getEmployee();
        LocalDate poEnd = a.getLineItem().getPurchaseOrder().getEndDate();
        if (!a.isActive() || e.getStatus() == EmployeeStatus.RESIGNED || e.isDropped() || e.isHireDatePending() || poEnd == null || !poEnd.isBefore(today)) return false;
        LocalDate billed = a.billableUntil();
        return billed.isBefore(today) && !billed.isBefore(poEnd) && (e.getLastWorkingDay() == null || e.getLastWorkingDay().isAfter(billed));
    }

    /**
     * Everyone waiting for an answer. choices: what is chosen so far; people left out keep the money for the others on
     * their line. Null = the suggestion: whoever the money covers continues, the rest wait.
     */
    @Transactional(readOnly = true)
    public List<Row> plan(List<Choice> choices) {
        LocalDate today = clock.today();
        List<PoAssignment> open = assignments.findAllWithDetails().stream().filter(a -> needsDecision(a, today)).toList();
        if (open.isEmpty()) return List.of();
        Map<Long, Choice> chosen = choices == null ? null : choices.stream().collect(Collectors.toMap(Choice::assignmentId, c -> c, (x, y) -> y));
        Map<Long, BigDecimal> left = moneyLeft(open, today);
        boolean prices = Access.seesUnitPrice();
        List<Row> out = new ArrayList<>();
        for (List<PoAssignment> line : open.stream().collect(Collectors.groupingBy(a -> a.getLineItem().getId(), LinkedHashMap::new, Collectors.toList())).values()) {
            PoLineItem li = line.get(0).getLineItem();
            PurchaseOrder po = li.getPurchaseOrder();
            BigDecimal money = left.get(li.getId());
            List<PoAssignment> on = line.stream().filter(a -> chosen == null || chosen.get(a.getId()) != null && CONTINUE.equals(chosen.get(a.getId()).action())).toList();
            LocalDate last = po.getStatus() == PoStatus.CLOSED ? null : lastCovered(on, money);
            for (PoAssignment a : line) {
                Employee e = a.getEmployee();
                LocalDate from = a.billableUntil().plusDays(1);
                LocalDate covered = !on.contains(a) || last == null || last.isBefore(from) ? null : ProRata.minOpen(last, e.getLastWorkingDay());
                Choice c = chosen == null ? null : chosen.get(a.getId());
                out.add(new Row(a.getId(), e.getId(), e.getEmployeeId(), e.getFullName(), e.getStatus().name(), e.getRole(),
                        a.effectiveProject().getId(), a.effectiveProject().getName(), po.getId(), po.getPoNumber(), po.displayStatus(today), po.getEndDate(),
                        li.getLineNumber(), li.getDescription(), po.getCurrency(), prices ? a.getMonthlyRate() : null, prices ? billed(a) : null,
                        from, e.getLastWorkingDay(), e.getContractEndDate(), prices ? money.max(BigDecimal.ZERO).setScale(2, RoundingMode.HALF_UP) : null,
                        covered, a.getPastEndUntil() != null && a.getPastEndUntil().isAfter(po.getEndDate()),
                        c != null ? c.action() : chosen == null && covered != null ? CONTINUE : chosen == null ? WAIT : null,
                        prices ? ProRata.amountBetween(a.getMonthlyRate(), from, ProRata.minOpen(today, e.getLastWorkingDay())) : null));
            }
        }
        out.sort(Comparator.comparing(Row::poEndDate).thenComparing(Row::poNumber)
                .thenComparing(Row::lineNumber, Comparator.comparingInt(String::length).thenComparing(Comparator.naturalOrder())).thenComparing(Row::employeeName));
        return out;
    }

    /** What the line bills for them a month: their price, never above the line's own. */
    private static BigDecimal billed(PoAssignment a) {
        BigDecimal line = a.getLineItem().getMonthlyRate();
        return line == null ? a.getMonthlyRate() : a.getMonthlyRate().min(line);
    }

    /** Budget less everything the line bills, days already confirmed after the PO end included. */
    private Map<Long, BigDecimal> moneyLeft(List<PoAssignment> open, LocalDate today) {
        Set<Long> poIds = open.stream().map(a -> a.getLineItem().getPurchaseOrder().getId()).collect(Collectors.toSet());
        LocalDate through = today;
        for (PoAssignment a : assignments.findAllWithDetails())
            if (poIds.contains(a.getLineItem().getPurchaseOrder().getId())) through = ProRata.max(through, a.billableUntil());
        // two months more: one-time rewards already planned on the line
        Map<Long, BigDecimal> used = invoiceService.usedByLine(open.stream().map(a -> a.getLineItem().getPurchaseOrder()).distinct().toList(), YearMonth.from(through).plusMonths(2));
        Map<Long, BigDecimal> out = new HashMap<>();
        for (PoAssignment a : open) {
            PoLineItem li = a.getLineItem();
            BigDecimal budget = li.getAllocatedAmount() == null ? BigDecimal.ZERO : li.getAllocatedAmount();
            out.put(li.getId(), budget.subtract(used.getOrDefault(li.getId(), BigDecimal.ZERO)));
        }
        return out;
    }

    /** The last whole day the money pays for all of them together, or null. */
    private static LocalDate lastCovered(List<PoAssignment> people, BigDecimal money) {
        if (people.isEmpty() || money.signum() <= 0) return null;
        LocalDate first = people.stream().map(a -> a.billableUntil().plusDays(1)).min(Comparator.naturalOrder()).orElseThrow();
        LocalDate limit = first.plusMonths(MAX_MONTHS), last = null;
        for (LocalDate d = first; !d.isAfter(limit); d = d.plusDays(1)) {
            BigDecimal cost = BigDecimal.ZERO;
            for (PoAssignment a : people)
                cost = cost.add(ProRata.amountBetween(billed(a), a.billableUntil().plusDays(1), ProRata.minOpen(d, a.getEmployee().getLastWorkingDay())));
            if (cost.subtract(money).compareTo(CENTS) > 0) break;
            last = d;
        }
        return last;
    }

    @Transactional
    public Applied apply(List<Choice> choices) {
        if (choices.isEmpty()) throw ApiException.rule("Choose at least one person.");
        LocalDate today = clock.today();
        Map<Long, Row> rows = plan(choices).stream().collect(Collectors.toMap(Row::assignmentId, r -> r));
        Map<Long, PoAssignment> byId = assignments.findAllById(rows.keySet()).stream().collect(Collectors.toMap(PoAssignment::getId, a -> a));
        int continued = 0, waiting = 0;
        for (Choice c : choices.stream().collect(Collectors.toMap(Choice::assignmentId, x -> x, (x, y) -> y, LinkedHashMap::new)).values()) {
            Row r = rows.get(c.assignmentId());
            if (r == null) throw ApiException.conflict("The list has changed.", Map.of("choices", "Someone in it was changed meanwhile. Open it again to see who is left."));
            PoAssignment a = byId.get(c.assignmentId());
            Employee e = a.getEmployee();
            PoLineItem li = a.getLineItem();
            PurchaseOrder po = li.getPurchaseOrder();
            BigDecimal price = c.monthlyRate() != null && Access.seesUnitPrice() ? c.monthlyRate() : a.getMonthlyRate();
            LocalDate until = r.from().minusDays(1);
            String line = po.getPoNumber() + " line " + li.getLineNumber(), who = e.getEmployeeId() + " " + e.getFullName();
            if (CONTINUE.equals(c.action())) {
                if (r.coveredUntil() == null)
                    throw ApiException.rule("No money left on " + line + ".", Map.of("choices", e.getFullName() + ": nothing is left on " + line + " to invoice. Choose to wait for a PO."));
                until = r.coveredUntil();
                a.setPastEndUntil(until);
                continued++;
                String text = line + " ended on " + po.getEndDate() + ": confirmed to keep invoicing it until " + until + ", as far as its money goes";
                audit.record("PO_END_CONTINUED", "Employee", e.getId(), e.getEmployeeId(), text);
                audit.record("PO_END_CONTINUED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + li.getLineNumber(), who + ": " + text);
                boolean open = until.isBefore(today) && (e.getLastWorkingDay() == null || e.getLastWorkingDay().isAfter(until));
                if (!open) continue;
            }
            waitForPo(a, until, price);
            waiting++;
        }
        return new Applied(continued, waiting);
    }

    /** Their time on the ended PO closes, and they hold a position without a PO from the day after. */
    private void waitForPo(PoAssignment a, LocalDate until, BigDecimal price) {
        Employee e = a.getEmployee();
        PoLineItem li = a.getLineItem();
        PurchaseOrder po = li.getPurchaseOrder();
        LocalDate from = until.plusDays(1);
        VacantPosition v = new VacantPosition(null, price, e.getRole() != null ? e.getRole() : li.getDescription(), null, from);
        v.setProject(a.effectiveProject());
        v.setTeam(e.getTeam());
        v.setPositionBudget(e.getPositionBudget());
        v.setNotes("PO " + po.getPoNumber() + " ended; waits for the next PO");
        v.holdFor(e, from);
        vacancies.save(v);
        a.close(until, PO_ENDED);
        String text = po.getPoNumber() + " line " + li.getLineNumber() + " is over: waits for a new PO from " + from + " at " + price.toPlainString()
                + (price.compareTo(a.getMonthlyRate()) == 0 ? " (same price)" : " (was " + a.getMonthlyRate().toPlainString() + ")") + ", position " + v.getCode();
        audit.record("PO_END_WAITING", "Employee", e.getId(), e.getEmployeeId(), text);
        audit.record("PO_END_WAITING", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + li.getLineNumber(), e.getEmployeeId() + " " + e.getFullName() + ": " + text);
    }

    @Transactional
    public void undo(Long employeePk) {
        Employee e = employees.findById(employeePk).orElseThrow(() -> ApiException.notFound("Employee " + employeePk + " not found."));
        List<PoAssignment> work = assignments.findByEmployeeIdOrderByStartDateDesc(employeePk);
        PoAssignment a = work.isEmpty() ? null : work.get(0);
        VacantPosition held = a == null || a.isActive() || a.getEndDate() == null ? null : vacancies.findByFilledById(employeePk).stream()
                .filter(v -> v.getStatus() == VacancyStatus.FILLED && !v.hasPo() && a.getEndDate().plusDays(1).equals(v.getFilledAt())).findFirst().orElse(null);
        boolean waits = held != null && PO_ENDED.equals(a.getEndReason()), continues = a != null && a.isActive() && a.getPastEndUntil() != null;
        if (!waits && !continues || e.getStatus() == EmployeeStatus.RESIGNED)
            throw ApiException.rule("Nothing to undo.", Map.of("employee", "Nothing confirmed after a PO end is open for " + e.getFullName() + "."));
        PurchaseOrder po = a.getLineItem().getPurchaseOrder();
        if (a.getPastEndUntil() != null) {
            List<String> billed = invoices.findNumbersBillingAfter(e.getEmployeeId(), po.getPoNumber(), po.getEndDate());
            if (!billed.isEmpty() && continues)
                throw ApiException.rule("Already invoiced.", Map.of("employee", "Days after the PO end are on " + String.join(", ", billed) + ". Delete that invoice first."));
            if (billed.isEmpty()) a.setPastEndUntil(null);
        }
        if (waits) { vacancies.delete(held); a.reopen(); }
        String text = po.getPoNumber() + " line " + a.getLineItem().getLineNumber() + ": what was confirmed after its end is undone" + (waits ? " (position " + held.getCode() + " removed)" : "");
        audit.record("PO_END_UNDONE", "Employee", employeePk, e.getEmployeeId(), text);
        audit.record("PO_END_UNDONE", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + a.getLineItem().getLineNumber(), e.getEmployeeId() + " " + e.getFullName() + ": " + text);
    }
}
