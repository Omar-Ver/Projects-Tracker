package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.security.Access;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * How a PO's budget has been consumed, month by month, for an executive summary. Uses the same day-based proration
 * as the dashboard and invoices: consumed = what the people on its lines cost up to today; planned = the rest of
 * their time to their last day or the PO end, plus open vacancies from when they're available; rewards count in
 * the month they are billed. Invoiced amounts come from issued invoices (when the user may see invoices).
 */
@Service
public class PoConsumptionService {

    public record MonthRow(String month, int headcount, BigDecimal consumed, BigDecimal planned, BigDecimal rewards,
                           BigDecimal invoiced, BigDecimal cumulative, double cumulativePct, boolean past) {}
    public record LineRow(String lineNumber, String description, BigDecimal value, BigDecimal consumed, BigDecimal planned,
                          BigDecimal remaining, double pctUsed, int people, List<LineMonth> months) {}
    /** One line in one month: consumed up to today, planned after (the same split as the PO's months). */
    public record LineMonth(String month, BigDecimal consumed, BigDecimal planned) {}
    public record PersonRow(Long employeePk, String employeeId, String name, String lineNumber, LocalDate from, LocalDate to,
                            boolean current, BigDecimal consumed, BigDecimal planned, List<PersonMonth> months) {}
    /**
     * One month of one person on this PO: days consumed (to today) and still planned out of the month's days, the monthly
     * rate charged (null when it changed within the month: see rates), and the amounts.
     */
    public record PersonMonth(String month, int daysConsumed, int daysPlanned, int daysInMonth, BigDecimal rate, List<BigDecimal> rates,
                              BigDecimal consumed, BigDecimal planned) {}
    public record Consumption(Long poId, String poNumber, String project, String status, String currency, LocalDate startDate,
                              LocalDate endDate, LocalDate asOf, BigDecimal value, BigDecimal consumed, BigDecimal planned,
                              BigDecimal projectedTotal, BigDecimal projectedLeft, BigDecimal remaining, double pctUsed,
                              double pctTimeElapsed, BigDecimal monthlyRunRate, LocalDate runsOutOn, BigDecimal invoiced,
                              int monthsTotal, int monthsElapsed, String verdict, List<MonthRow> months, List<LineRow> lines,
                              List<PersonRow> people) {}

    private final PurchaseOrderRepository orders;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final EmployeeRewardRepository rewards;
    private final InvoiceRepository invoices;
    private final ClockService clock;
    private final CostSplitService costSplits;
    private final LineChargeService lineCharges;

    public PoConsumptionService(PurchaseOrderRepository orders, PoAssignmentRepository assignments, VacantPositionRepository vacancies,
                                EmployeeRewardRepository rewards, InvoiceRepository invoices, ClockService clock,
                                CostSplitService costSplits, LineChargeService lineCharges) {
        this.costSplits = costSplits;
        this.lineCharges = lineCharges;
        this.orders = orders; this.assignments = assignments; this.vacancies = vacancies; this.rewards = rewards;
        this.invoices = invoices; this.clock = clock;
    }

    @Transactional(readOnly = true)
    public Consumption consumption(Long poId) {
        PurchaseOrder po = orders.findById(poId).orElseThrow(() -> ApiException.notFound("Purchase order " + poId + " not found."));
        LocalDate today = clock.today();
        LocalDate start = po.getStartDate(), end = po.getEndDate();
        Set<Long> lineIds = new HashSet<>();
        po.getLineItems().forEach(li -> lineIds.add(li.getId()));
        // the months start earlier when someone is billed for a lead-in month before the PO starts, and run on when a
        // one-time reward on its lines is billed after the PO ended (it is still taken from that line)
        YearMonth first = YearMonth.from(start), last = YearMonth.from(end);
        for (EmployeeReward r : rewards.findAll()) {
            if (r.getLineItem() == null || !lineIds.contains(r.getLineItem().getId())) continue;
            YearMonth y = YearMonth.of(r.getBillingYear(), r.getBillingMonth());
            if (y.isAfter(last)) last = y;
        }
        for (PoAssignment a : assignments.findAllWithDetails()) {
            if (!lineIds.contains(a.getLineItem().getId())) continue;
            YearMonth f = YearMonth.from(ProRata.billingStart(a.getStartDate(), start));
            if (f.isBefore(first)) first = f;
            // confirmed to be billed after the PO ended
            LocalDate until = a.billableUntil();
            if (until != null && YearMonth.from(until).isAfter(last)) last = YearMonth.from(until);
        }
        Map<YearMonth, BigDecimal[]> m = new LinkedHashMap<>();   // [consumed, planned, rewards, invoiced]
        Map<YearMonth, Integer> heads = new HashMap<>();
        for (YearMonth y = first; !y.isAfter(last); y = y.plusMonths(1)) m.put(y, zeros());
        Map<Long, BigDecimal[]> perLine = new HashMap<>();          // [consumed, planned]
        Map<Long, Integer> peoplePerLine = new HashMap<>();
        Map<Long, Map<YearMonth, BigDecimal[]>> lineMonths = new HashMap<>();   // per line, per month: [consumed, planned]
        java.util.function.BiFunction<Long, YearMonth, BigDecimal[]> lm = (line, y) -> lineMonths.computeIfAbsent(line, k -> new HashMap<>()).computeIfAbsent(y, k -> zeros());
        List<PersonRow> people = new ArrayList<>();

        CostSplitService.Plan plan = costSplits.plan();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            boolean onPo = lineIds.contains(a.getLineItem().getId());
            Employee e = a.getEmployee();
            PurchaseOrder own = a.getLineItem().getPurchaseOrder();
            LocalDate from = ProRata.billingStart(a.getStartDate(), own.getStartDate());
            LocalDate to = a.billableUntil();
            if (to.isBefore(from)) continue;
            // the time charged to this PO's lines: all of it, or what a cost split moves here from another PO
            List<CostSplitService.Charge> here = plan.charges(a, from, to).stream().filter(c -> lineIds.contains(c.line().getId())).toList();
            if (here.isEmpty() && !onPo) continue;
            BigDecimal used = BigDecimal.ZERO, ahead = BigDecimal.ZERO;
            Map<YearMonth, PersonMonthAcc> pm = new java.util.TreeMap<>();
            for (CostSplitService.Charge c : here) {
                BigDecimal cUsed = BigDecimal.ZERO, cAhead = BigDecimal.ZERO;
                for (YearMonth y = YearMonth.from(c.from()); !y.isAfter(YearMonth.from(c.to())); y = y.plusMonths(1)) {
                    LocalDate ms = ProRata.max(y.atDay(1), c.from()), me = ProRata.minOpen(y.atEndOfMonth(), c.to());
                    BigDecimal[] row = m.get(y);
                    if (row == null) continue;
                    if (!ms.isAfter(today)) {
                        BigDecimal u = ProRata.amountBetween(c.rate(), ms, ProRata.minOpen(me, today));
                        row[0] = row[0].add(u); cUsed = cUsed.add(u);
                        lm.apply(c.line().getId(), y)[0] = lm.apply(c.line().getId(), y)[0].add(u);
                        PersonMonthAcc acc = pm.computeIfAbsent(y, k -> new PersonMonthAcc());
                        acc.consumed = acc.consumed.add(u); acc.daysConsumed += days(ms, ProRata.minOpen(me, today)); acc.rates.add(c.rate());
                    }
                    if (me.isAfter(today) && a.isActive()) {
                        BigDecimal p = ProRata.amountBetween(c.rate(), ProRata.max(ms, today.plusDays(1)), me);
                        row[1] = row[1].add(p); cAhead = cAhead.add(p);
                        lm.apply(c.line().getId(), y)[1] = lm.apply(c.line().getId(), y)[1].add(p);
                        PersonMonthAcc acc = pm.computeIfAbsent(y, k -> new PersonMonthAcc());
                        acc.planned = acc.planned.add(p); acc.daysPlanned += days(ProRata.max(ms, today.plusDays(1)), me); acc.rates.add(c.rate());
                    }
                }
                BigDecimal[] l = perLine.computeIfAbsent(c.line().getId(), k -> zeros());
                l[0] = l[0].add(cUsed); l[1] = l[1].add(cAhead);
                used = used.add(cUsed); ahead = ahead.add(cAhead);
            }
            if (onPo) {
                // headcount: the people whose own line is on this PO
                for (YearMonth y = YearMonth.from(from); !y.isAfter(YearMonth.from(to)); y = y.plusMonths(1)) {
                    if (!m.containsKey(y)) continue;
                    LocalDate snap = y.atEndOfMonth().isAfter(today) && !y.isAfter(YearMonth.from(today)) ? today : y.atEndOfMonth();
                    if (!from.isAfter(snap) && !to.isBefore(snap)) heads.merge(y, 1, Integer::sum);
                }
                peoplePerLine.merge(a.getLineItem().getId(), 1, Integer::sum);
                people.add(new PersonRow(e.getId(), e.getEmployeeId(), e.getFullName(), a.getLineItem().getLineNumber(), from, to,
                        a.isActive(), money(used), money(ahead), personMonths(pm)));
            } else {
                String lines = here.stream().map(c -> c.line().getLineNumber()).distinct().reduce((x, y) -> x + ", " + y).orElse("");
                people.add(new PersonRow(e.getId(), e.getEmployeeId(), e.getFullName(), lines + " (cost split)", here.get(0).from(),
                        here.get(here.size() - 1).to(), a.isActive(), money(used), money(ahead), personMonths(pm)));
            }
        }
        // open vacancies: planned from when they're available (never before tomorrow)
        for (VacantPosition v : vacancies.findAllWithDetails()) {
            if (v.getStatus() != VacancyStatus.OPEN || !v.hasPo() || !lineIds.contains(v.getLineItem().getId()) || v.getMonthlyRate() == null) continue;
            if (v.waitsForLeaverDate()) continue;   // the leaver is still billed until their last working day is set
            LocalDate from = ProRata.max(ProRata.max(v.getAvailableFrom(), start), today.plusDays(1));
            for (YearMonth y = YearMonth.from(from); !from.isAfter(end) && !y.isAfter(last); y = y.plusMonths(1)) {
                LocalDate ms = ProRata.max(y.atDay(1), from), me = ProRata.minOpen(y.atEndOfMonth(), end);
                if (me.isBefore(ms)) continue;
                BigDecimal p = ProRata.amountBetween(v.getMonthlyRate(), ms, me);
                m.get(y)[1] = m.get(y)[1].add(p);
                perLine.computeIfAbsent(v.getLineItem().getId(), k -> zeros())[1] = perLine.get(v.getLineItem().getId())[1].add(p);
                lm.apply(v.getLineItem().getId(), y)[1] = lm.apply(v.getLineItem().getId(), y)[1].add(p);
            }
        }
        // one-time rewards billed on its lines, in their billing month (consumed once that month has started)
        for (EmployeeReward r : rewards.findAll()) {
            if (!lineIds.contains(r.getLineItem().getId())) continue;
            YearMonth y = YearMonth.of(r.getBillingYear(), r.getBillingMonth());
            BigDecimal[] row = m.get(y);
            if (row == null) continue;
            row[2] = row[2].add(r.getAmount());
            BigDecimal[] l = perLine.computeIfAbsent(r.getLineItem().getId(), k -> zeros());
            BigDecimal[] rl = lm.apply(r.getLineItem().getId(), y);
            if (y.isAfter(YearMonth.from(today))) { row[1] = row[1].add(r.getAmount()); l[1] = l[1].add(r.getAmount()); rl[1] = rl[1].add(r.getAmount()); }
            else { row[0] = row[0].add(r.getAmount()); l[0] = l[0].add(r.getAmount()); rl[0] = rl[0].add(r.getAmount()); }
        }
        // charges on its lines without a candidate: like a person on the line (consumed up to today, planned after)
        for (PoLineCharge c : lineCharges.onPo(poId)) {
            BigDecimal[] l = perLine.computeIfAbsent(c.getLineItem().getId(), k -> zeros());
            for (YearMonth y = YearMonth.from(c.getStartDate()); !y.isAfter(YearMonth.from(c.getEndDate())); y = y.plusMonths(1)) {
                BigDecimal[] row = m.get(y);
                if (row == null) continue;
                LocalDate ms = ProRata.max(y.atDay(1), c.getStartDate()), me = ProRata.minOpen(y.atEndOfMonth(), c.getEndDate());
                if (!ms.isAfter(today)) {
                    BigDecimal u = ProRata.amountBetween(c.getMonthlyAmount(), ms, ProRata.minOpen(me, today));
                    row[0] = row[0].add(u); l[0] = l[0].add(u);
                    lm.apply(c.getLineItem().getId(), y)[0] = lm.apply(c.getLineItem().getId(), y)[0].add(u);
                }
                if (me.isAfter(today)) {
                    BigDecimal p = ProRata.amountBetween(c.getMonthlyAmount(), ProRata.max(ms, today.plusDays(1)), me);
                    row[1] = row[1].add(p); l[1] = l[1].add(p);
                    lm.apply(c.getLineItem().getId(), y)[1] = lm.apply(c.getLineItem().getId(), y)[1].add(p);
                }
            }
        }
        // issued invoices: the lines billed to this PO, by billing month
        boolean seesInvoices = Access.can(Permission.SEE_INVOICES);
        BigDecimal invoicedTotal = BigDecimal.ZERO;
        if (seesInvoices) {
            for (Invoice inv : com.poms.security.ClientVisibility.unrestricted(() -> invoices.findAll())) {   // only this PO's lines are used
                YearMonth y = YearMonth.of(inv.getBillingYear(), inv.getBillingMonth());
                for (InvoiceLine l : inv.getLines()) {
                    if (!po.getPoNumber().equalsIgnoreCase(l.getPoNumber())) continue;
                    BigDecimal[] row = m.get(y);
                    if (row != null) row[3] = row[3].add(l.getAmount());
                    invoicedTotal = invoicedTotal.add(l.getAmount());
                }
            }
        }

        BigDecimal value = po.getTotalValue();
        List<MonthRow> months = new ArrayList<>();
        BigDecimal cum = BigDecimal.ZERO, consumed = BigDecimal.ZERO, planned = BigDecimal.ZERO;
        for (Map.Entry<YearMonth, BigDecimal[]> en : m.entrySet()) {
            BigDecimal[] r = en.getValue();
            consumed = consumed.add(r[0]); planned = planned.add(r[1]);
            cum = cum.add(r[0]).add(r[1]);
            boolean past = !en.getKey().isAfter(YearMonth.from(today));
            months.add(new MonthRow(en.getKey().toString(), heads.getOrDefault(en.getKey(), 0), money(r[0]), money(r[1]), money(r[2]),
                    seesInvoices ? money(r[3]) : null, money(cum), pct(cum, value), past));
        }
        List<LineRow> lines = new ArrayList<>();
        for (PoLineItem li : po.getLineItems()) {
            BigDecimal[] l = perLine.getOrDefault(li.getId(), zeros());
            lines.add(new LineRow(li.getLineNumber(), li.getDescription(), money(li.getAllocatedAmount()), money(l[0]), money(l[1]),
                    money(li.getAllocatedAmount().subtract(l[0])), pct(l[0], li.getAllocatedAmount()), peoplePerLine.getOrDefault(li.getId(), 0),
                    lineMonthRows(m.keySet(), lineMonths.getOrDefault(li.getId(), Map.of()))));
        }
        people.sort(Comparator.comparing(PersonRow::current).reversed().thenComparing(PersonRow::consumed, Comparator.reverseOrder()));

        BigDecimal projected = consumed.add(planned);
        long totalDays = ChronoUnit.DAYS.between(start, end) + 1;
        long doneDays = Math.max(0, Math.min(totalDays, ChronoUnit.DAYS.between(start, today) + 1));
        double pctTime = totalDays <= 0 ? 0 : Math.round(doneDays * 1000.0 / totalDays) / 10.0;
        double pctUsed = pct(consumed, value);
        // monthly run rate = what the people on it now cost per month; when that would use up the rest of the budget
        BigDecimal runRate = BigDecimal.ZERO;
        for (PoAssignment a : assignments.findAllWithDetails()) {
            if (!a.isActive() || a.getMonthlyRate() == null) continue;
            // what they bill on this PO's lines today (a cost split may move part of it to or from other POs)
            for (CostSplitService.Charge c : plan.today(a, today))
                if (lineIds.contains(c.line().getId())) runRate = runRate.add(c.rate());
        }
        BigDecimal remaining = value.subtract(consumed);
        LocalDate runsOut = null;
        if (runRate.signum() > 0 && remaining.signum() > 0 && !today.isAfter(end)) {
            long days = remaining.multiply(BigDecimal.valueOf(30.4375)).divide(runRate, 0, RoundingMode.DOWN).longValue();
            runsOut = today.plusDays(days);
            if (runsOut.isAfter(end)) runsOut = null;   // lasts beyond the PO end: nothing to flag
        }
        String verdict = projected.compareTo(value) > 0 ? "OVER"
                : runsOut != null ? "RUNS_OUT_EARLY"
                : pctUsed > pctTime + 10 ? "AHEAD" : pctUsed < pctTime - 20 ? "UNDER_USED" : "ON_TRACK";
        int monthsTotal = m.size();
        int monthsElapsed = (int) m.keySet().stream().filter(y -> !y.isAfter(YearMonth.from(today))).count();
        return new Consumption(po.getId(), po.getPoNumber(), po.getProject().getName(), po.displayStatus(today), po.getCurrency(),
                start, end, today, money(value), money(consumed), money(planned), money(projected), money(value.subtract(projected)),
                money(remaining), pctUsed, pctTime, money(runRate), runsOut, seesInvoices ? money(invoicedTotal) : null,
                monthsTotal, monthsElapsed, verdict, months, lines, people);
    }

    /** A line's months, in the PO's month order (every month, so the line rows line up with the PO's month columns). */

    private static final class PersonMonthAcc {
        BigDecimal consumed = BigDecimal.ZERO, planned = BigDecimal.ZERO;
        int daysConsumed, daysPlanned;
        final java.util.LinkedHashSet<BigDecimal> rates = new java.util.LinkedHashSet<>();
    }

    private static int days(LocalDate from, LocalDate to) {
        return to.isBefore(from) ? 0 : (int) java.time.temporal.ChronoUnit.DAYS.between(from, to) + 1;
    }

    private static List<PersonMonth> personMonths(Map<YearMonth, PersonMonthAcc> pm) {
        List<PersonMonth> out = new ArrayList<>();
        pm.forEach((y, a) -> {
            List<BigDecimal> rates = a.rates.stream().map(r -> r.setScale(2, java.math.RoundingMode.HALF_UP)).distinct().toList();
            out.add(new PersonMonth(y.toString(), a.daysConsumed, a.daysPlanned, y.lengthOfMonth(), rates.size() == 1 ? rates.get(0) : null, rates,
                    money(a.consumed), money(a.planned)));
        });
        return out;
    }
    private static List<LineMonth> lineMonthRows(Set<YearMonth> months, Map<YearMonth, BigDecimal[]> byMonth) {
        List<LineMonth> out = new ArrayList<>();
        for (YearMonth y : months) {
            BigDecimal[] v = byMonth.getOrDefault(y, zeros());
            out.add(new LineMonth(y.toString(), money(v[0]), money(v[1])));
        }
        return out;
    }

    private static BigDecimal[] zeros() { return new BigDecimal[]{BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO}; }
    private static BigDecimal money(BigDecimal v) { return v == null ? null : v.setScale(2, RoundingMode.HALF_UP); }
    private static double pct(BigDecimal part, BigDecimal whole) {
        return whole == null || whole.signum() == 0 ? 0 : part.multiply(BigDecimal.valueOf(100)).divide(whole, 1, RoundingMode.HALF_UP).doubleValue();
    }
}
