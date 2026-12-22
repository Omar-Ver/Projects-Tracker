package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.PoAssignmentRepository;
import com.poms.repository.VacantPositionRepository;
import com.poms.security.ClientVisibility;
import com.poms.web.dto.EmployeeDtos.WaitingForPo;
import com.poms.web.dto.InvoiceDtos.WaitingLine;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;
import java.util.stream.Collectors;

/**
 * People working before their PO arrived: they fill a position that has no PO line yet. The position's monthly rate is
 * their temporary unit price: it only shows what each month will be worth. Nothing of it is ever on an invoice. Once the
 * position is put on a PO line, the person is billed that line's price. Days before that PO started stay listed, as not
 * covered by a PO, until PO work is recorded for them.
 */
@Service
public class WaitingForPoService {

    private final VacantPositionRepository vacancies;
    private final PoAssignmentRepository assignments;
    private final SettingsService settings;
    private final AuditService audit;

    private final ClockService clock;

    public WaitingForPoService(VacantPositionRepository vacancies, PoAssignmentRepository assignments, SettingsService settings, AuditService audit, ClockService clock) {
        this.clock = clock;
        this.vacancies = vacancies; this.assignments = assignments; this.settings = settings; this.audit = audit;
    }

    /** The days worked without a PO; to = null: still going on. uncovered: they are on a PO that starts after these days. */
    record Period(LocalDate from, LocalDate to, boolean uncovered) {}

    private static boolean mayWait(VacantPosition v) {
        return v.getFilledBy() != null && (v.getWaitedFrom() != null || v.getStatus() == VacancyStatus.FILLED && !v.hasPo());
    }

    /**
     * From the hiring date, or for someone who was on a PO before, from the day they took this position and after that
     * PO work ended; until the last working day or the day before they went on a PO line. Null when there is none.
     */
    static Period period(VacantPosition v, List<PoAssignment> poWork) {
        Employee e = v.getFilledBy();
        if (!mayWait(v) || e.isHireDatePending() || e.isDropped()) return null;
        if (e.getStatus() == EmployeeStatus.RESIGNED && e.getLastWorkingDay() == null) return null;
        boolean poBefore = v.getFilledAt() != null && poWork.stream().anyMatch(a -> a.getStartDate().isBefore(v.getFilledAt()));
        LocalDate from = v.getWaitedFrom() != null ? ProRata.max(v.getWaitedFrom(), e.getHireDate())
                : poBefore ? ProRata.max(v.getFilledAt(), e.getHireDate()) : e.getHireDate();
        boolean uncovered = false;
        LocalDate to = e.getLastWorkingDay();
        for (PoAssignment a : poWork.stream().sorted(Comparator.comparing(PoAssignment::getStartDate)).toList()) {
            // the first day billed on that PO
            LocalDate billed = ProRata.billingStart(a.getStartDate(), a.getLineItem().getPurchaseOrder().getStartDate());
            if (billed.isAfter(from)) { to = ProRata.minOpen(to, billed.minusDays(1)); uncovered = true; break; }
            if (a.isActive() || a.getEndDate() == null) return null;
            from = ProRata.max(from, a.getEndDate().plusDays(1));
        }
        if (v.getWaitedFrom() != null && !uncovered) return null;   // PO work covers all of it now
        return to != null && to.isBefore(from) ? null : new Period(from, to, uncovered);
    }

    /**
     * Someone working without a running PO, from - to (null: still going on). ended: they are still on this PO work, but its
     * PO is over and nobody confirmed how to go on; null for someone holding a position without a PO. price: the temporary
     * unit price, or the ended PO's; null when none was set.
     */
    record Stay(VacantPosition position, PoAssignment ended, Employee employee, Project project, LocalDate from, LocalDate to, boolean uncovered,
                BigDecimal price, String currency) {
        boolean covers(LocalDate d) { return !from.isAfter(d) && (to == null || !to.isBefore(d)); }
    }

    /** Everyone who works, or worked, days without a PO: the one list behind the invoice page, the Dashboard and the reports. */
    @Transactional(readOnly = true)
    public List<Stay> stays() {
        List<VacantPosition> held = vacancies.findAllWithDetails().stream()
                .filter(WaitingForPoService::mayWait).toList();
        // still on a PO that ended: nothing is billed until someone confirms how to go on
        List<PoAssignment> ended = assignments.findAllWithDetails().stream().filter(a -> PoEndService.needsDecision(a, clock.today())).toList();
        if (held.isEmpty() && ended.isEmpty()) return List.of();
        // also work on a PO the user can't see: those days are not waiting
        Map<Long, List<PoAssignment>> poWork = ClientVisibility.unrestricted(assignments::findAllWithDetails).stream()
                .collect(Collectors.groupingBy(a -> a.getEmployee().getId()));
        String currency = settings.currency();
        List<Stay> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (VacantPosition v : held) {
            Employee e = v.getFilledBy();
            Period p = period(v, poWork.getOrDefault(e.getId(), List.of()));
            if (p == null || !seen.add(e.getId() + "/" + p.from())) continue;
            out.add(new Stay(v, null, e, v.effectiveProject(), p.from(), p.to(), p.uncovered(), v.getTemporaryRate(), currency));
        }
        for (PoAssignment a : ended)
            out.add(new Stay(null, a, a.getEmployee(), a.effectiveProject(), a.billableUntil().plusDays(1), a.getEmployee().getLastWorkingDay(), false,
                    a.getMonthlyRate(), a.getLineItem().getPurchaseOrder().getCurrency()));
        return out;
    }

    /** What one month of it is worth; null when the month has nothing of it. */
    static WaitingLine line(Stay s, YearMonth ym) {
        ProRata.Window w = ProRata.window(ym, s.from(), s.to());
        // days no PO covers stay listed in the months after them
        if (w == null && (!s.uncovered() || s.from().isAfter(ym.atEndOfMonth()))) return null;
        Employee e = s.employee();
        Project p = s.project();
        PurchaseOrder po = s.ended() == null ? null : s.ended().getLineItem().getPurchaseOrder();
        int days = w == null ? 0 : w.activeDays();
        BigDecimal price = s.price();
        LocalDate to = w == null ? s.to() : w.to();
        return new WaitingLine(s.position() == null ? null : s.position().getId(), e.getId(), e.getEmployeeId(), e.getFullName(),
                s.position() == null ? e.getRole() : s.position().getRole(), p == null ? null : p.getId(), p == null ? null : p.getName(),
                w == null ? s.from() : w.from(), to, days, ym.lengthOfMonth(), price, price == null ? null : ProRata.amount(price, days, ym.lengthOfMonth()),
                s.from(), price == null ? null : ProRata.amountBetween(price, s.from(), to), s.currency(),
                s.uncovered() ? s.to() : null, po == null ? null : po.getPoNumber(), po == null ? null : po.getEndDate());
    }

    /** What the month is worth for everyone waiting for a PO, under the invoice's project and SPOC filters (empty = all). */
    @Transactional(readOnly = true)
    public List<WaitingLine> month(YearMonth ym, Set<Long> projectIds, Set<String> spocs) {
        return stays().stream().filter(s -> {
                    Project p = s.project();
                    if (!projectIds.isEmpty() && (p == null || !projectIds.contains(p.getId()))) return false;
                    return spocs.isEmpty() || spocs.contains(s.ended() != null ? InvoiceService.spocOf(s.ended().getLineItem().getPurchaseOrder(), p)
                            : p == null || p.getSpocName() == null ? "" : p.getSpocName().trim().toUpperCase(Locale.ROOT));
                }).map(s -> line(s, ym)).filter(Objects::nonNull)
                .sorted(Comparator.comparing((WaitingLine l) -> l.projectName() == null ? "" : l.projectName()).thenComparing(WaitingLine::employeeName)).toList();
    }

    /** For a profile: the position this person holds while waiting for a PO, or null. all: every position. */
    WaitingForPo of(List<VacantPosition> all, Employee e, List<PoAssignment> poWork) {
        WaitingForPo earlier = null;   // days before a PO started; waiting now comes first
        for (VacantPosition v : all) {
            if (v.getFilledBy() == null || !v.getFilledBy().getId().equals(e.getId()) || e.getStatus() == EmployeeStatus.RESIGNED) continue;
            Period p = period(v, poWork);
            if (p == null) continue;
            BigDecimal price = com.poms.security.Access.seesUnitPrice() ? v.getTemporaryRate() : null;
            WaitingForPo found = new WaitingForPo(v.getId(), v.effectiveProject() == null ? null : v.effectiveProject().getName(), p.from(),
                    price, settings.currency(), p.uncovered() ? p.to() : null,
                    p.uncovered() && price != null ? ProRata.amountBetween(price, p.from(), p.to()) : null);
            if (!p.uncovered()) return found;
            if (earlier == null) earlier = found;
        }
        return earlier;
    }

    /** Sets (or with null, clears) the temporary unit price of someone working without a PO. */
    @Transactional
    public void setPrice(Long vacancyId, BigDecimal price) {
        VacantPosition v = vacancies.findById(vacancyId).orElseThrow(() -> ApiException.notFound("Vacancy " + vacancyId + " not found."));
        if (v.hasPo() && v.getWaitedFrom() == null)
            throw ApiException.rule("Already on a PO.", Map.of("monthlyRate", "This position is on PO " + v.getLineItem().getPurchaseOrder().getPoNumber()
                    + " now: the PO line's price is used."));
        if (!mayWait(v))
            throw ApiException.rule("Nobody works on this position.", Map.of("monthlyRate", "A temporary unit price is for someone already working without a PO."));
        BigDecimal old = v.getTemporaryRate();
        if (old == null ? price == null : price != null && old.compareTo(price) == 0) return;
        v.setTemporaryRate(price);
        Employee e = v.getFilledBy();
        Project p = v.effectiveProject();
        String text = (v.getWaitedFrom() != null ? "Unit price for the days before the PO: " : "Temporary unit price until the PO arrives: ") + (old == null ? "not set" : old.toPlainString()) + " → " + (price == null ? "not set" : price.toPlainString());
        audit.record("TEMPORARY_PRICE_CHANGED", "Employee", e.getId(), e.getEmployeeId(), text);
        audit.record("TEMPORARY_PRICE_CHANGED", "Project", p == null ? null : p.getId(), "vacancy " + v.getCode(), e.getEmployeeId() + " " + e.getFullName() + ": " + text);
    }
}
