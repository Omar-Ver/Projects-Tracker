package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.web.dto.CostSplitDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.*;

/**
 * Cost splits: for one month or a period, a person's monthly unit price is billed across their own PO line and other
 * PO lines. The shares always add up to the unit price (they are fractions of it, so they follow a price change).
 *
 * <p>{@link #plan()} is what invoices, the dashboard, PO consumption and line alerts use to know which line each day of
 * a person's time is charged to.</p>
 */
@Service
public class CostSplitService {

    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("MMM yyyy", Locale.ENGLISH);

    private final CostSplitRepository splits;
    private final EmployeeRepository employees;
    private final PoAssignmentRepository assignments;
    private final PoLineItemRepository lineItems;
    private final PurchaseOrderRepository orders;
    private final InvoiceRepository invoices;
    private final AuditService audit;
    private final ClockService clock;

    public CostSplitService(CostSplitRepository splits, EmployeeRepository employees, PoAssignmentRepository assignments,
                            PoLineItemRepository lineItems, PurchaseOrderRepository orders, InvoiceRepository invoices,
                            AuditService audit, ClockService clock) {
        this.splits = splits; this.employees = employees; this.assignments = assignments; this.lineItems = lineItems;
        this.orders = orders; this.invoices = invoices; this.audit = audit; this.clock = clock;
    }

    // ------------------------------------------------------------------ charges (used by billing and dashboards)

    /** Part of a person's time charged to one line: the monthly rate billed there between from and to (inclusive). */
    /**
     * rate = what the line bills per month: the person's price (or their share of it), but never more than the line
     * item's own unit price. requested = that before the cap; the difference is not billed until it is split onto
     * another line (see {@link #missing()}).
     */
    public record Charge(PoLineItem line, BigDecimal rate, LocalDate from, LocalDate to, CostSplit split, BigDecimal fraction, BigDecimal requested) {
        Charge(PoLineItem line, BigDecimal price, LocalDate from, LocalDate to, CostSplit split, BigDecimal fraction) {
            this(line, capped(line, price), from, to, split, fraction, price);
        }
        public boolean isSplit() { return split != null; }
        /** Per month: what is above the line item's price and so not billed (0 when nothing). */
        public BigDecimal missing() { return requested == null ? BigDecimal.ZERO : requested.subtract(rate).max(BigDecimal.ZERO); }
        private static BigDecimal capped(PoLineItem line, BigDecimal price) {
            BigDecimal limit = line.getMonthlyRate();
            return price == null || limit == null || price.compareTo(limit) <= 0 ? price : limit;
        }
    }

    /** The cost splits in force, ready to answer "where is this assignment's cost charged between two dates?". */
    public static final class Plan {
        private final Map<Long, List<CostSplit>> byAssignment = new HashMap<>();
        private final Map<Long, Set<Long>> guestsByLine = new HashMap<>();

        Plan(List<CostSplit> all) {
            for (CostSplit s : all) {
                Long aid = s.getAssignment().getId();
                byAssignment.computeIfAbsent(aid, k -> new ArrayList<>()).add(s);
                for (CostSplitShare sh : s.getShares())
                    if (!sh.getLineItem().getId().equals(s.getAssignment().getLineItem().getId()))
                        guestsByLine.computeIfAbsent(sh.getLineItem().getId(), k -> new HashSet<>()).add(aid);
            }
            byAssignment.values().forEach(l -> l.sort(Comparator.comparing(CostSplit::getStartDate)));
        }

        public boolean isEmpty() { return byAssignment.isEmpty(); }

        /** Assignments on other lines that charge part of their cost to this line. */
        public Set<Long> guestAssignments(Long lineItemId) { return guestsByLine.getOrDefault(lineItemId, Set.of()); }

        /**
         * How the cost of assignment {@code a} between {@code from} and {@code to} (null = open) is charged: on its own
         * line outside split periods, and divided between the split's lines inside them.
         */
        public List<Charge> charges(PoAssignment a, LocalDate from, LocalDate to) {
            List<Charge> out = new ArrayList<>();
            if (from == null || (to != null && to.isBefore(from))) return out;
            LocalDate cursor = from;
            for (CostSplit s : byAssignment.getOrDefault(a.getId(), List.of())) {
                if (to != null && s.getStartDate().isAfter(to)) break;
                if (s.getEndDate().isBefore(cursor)) continue;
                LocalDate segFrom = ProRata.max(s.getStartDate(), cursor), segTo = ProRata.minOpen(s.getEndDate(), to);
                if (segFrom.isAfter(cursor)) out.add(new Charge(a.getLineItem(), a.getMonthlyRate(), cursor, segFrom.minusDays(1), null, BigDecimal.ONE));
                List<BigDecimal> rates = shareRates(a.getMonthlyRate(), s.getShares());
                for (int i = 0; i < s.getShares().size(); i++) {
                    CostSplitShare sh = s.getShares().get(i);
                    out.add(new Charge(sh.getLineItem(), rates.get(i), segFrom, segTo, s, sh.getFraction()));
                }
                cursor = segTo.plusDays(1);
            }
            if (to == null || !cursor.isAfter(to)) out.add(new Charge(a.getLineItem(), a.getMonthlyRate(), cursor, to, null, BigDecimal.ONE));
            return out;
        }

        /** Only the charges on one line. */
        public List<Charge> chargesOn(PoAssignment a, LocalDate from, LocalDate to, Long lineItemId) {
            return charges(a, from, to).stream().filter(c -> c.line().getId().equals(lineItemId)).toList();
        }

        /** What the assignment costs per month on each line today (for run rates). */
        public List<Charge> today(PoAssignment a, LocalDate today) { return charges(a, today, today); }
    }

    @Transactional(readOnly = true)
    public Plan plan() { return new Plan(splits.findAllActiveWithShares()); }

    /** Each share's monthly amount of a unit price; rounding is put on the largest share so they add up exactly. */
    static List<BigDecimal> shareRates(BigDecimal unitPrice, List<CostSplitShare> shares) {
        List<BigDecimal> out = new ArrayList<>();
        if (unitPrice == null) { shares.forEach(s -> out.add(BigDecimal.ZERO)); return out; }
        BigDecimal sum = BigDecimal.ZERO;
        int largest = 0;
        for (int i = 0; i < shares.size(); i++) {
            BigDecimal v = unitPrice.multiply(shares.get(i).getFraction()).setScale(2, RoundingMode.HALF_UP);
            out.add(v); sum = sum.add(v);
            if (shares.get(i).getFraction().compareTo(shares.get(largest).getFraction()) > 0) largest = i;
        }
        BigDecimal diff = unitPrice.setScale(2, RoundingMode.HALF_UP).subtract(sum);
        if (!out.isEmpty() && diff.signum() != 0) out.set(largest, out.get(largest).add(diff));
        return out;
    }

    // ------------------------------------------------------------------ reading

    @Transactional(readOnly = true)
    public List<CostSplitDto> list(Long employeePk) {
        Employee e = employee(employeePk);
        Set<YearMonth> invoiced = invoicedMonths(e);
        return splits.findByEmployeeIdOrderByStartDateDescIdDesc(e.getId()).stream().map(s -> dto(s, invoiced)).toList();
    }

    @Transactional(readOnly = true)
    public Options options(Long employeePk) {
        Employee e = employee(employeePk);
        PoAssignment a = ownAssignment(e);
        PurchaseOrder home = a.getLineItem().getPurchaseOrder();
        List<LineOption> lines = new ArrayList<>();
        for (PurchaseOrder po : orders.findAllWithDetails()) {
            if (po.getStatus() == PoStatus.CLOSED || !Objects.equals(po.getCurrency(), home.getCurrency())) continue;
            if (!ClientService.sameClient(home.getProject(), po.getProject())) continue;   // only their own client's POs
            for (PoLineItem li : po.getLineItems())
                lines.add(new LineOption(li.getId(), po.getId(), po.getPoNumber(), po.getProject().getName(), li.getLineNumber(),
                        li.getDescription(), li.getMonthlyRate(), po.getStartDate(), po.getEndDate(), po.displayStatus(clock.today()),
                        li.getId().equals(a.getLineItem().getId())));
        }
        lines.sort(Comparator.comparing((LineOption o) -> !o.ownLine()).thenComparing(o -> !o.poId().equals(home.getId()))
                .thenComparing(LineOption::poNumber).thenComparing(LineOption::lineNumber));
        LocalDate[] w = window(e, a);
        return new Options(a.getId(), a.getLineItem().getId(), home.getPoNumber(), a.getLineItem().getLineNumber(),
                a.getLineItem().getDescription(), a.getMonthlyRate(), home.getCurrency(), w[0], w[1], lines);
    }

    // ------------------------------------------------------------------ changes

    @Transactional
    public CostSplitDto create(Long employeePk, CostSplitRequest req) {
        Employee e = employee(employeePk);
        PoAssignment a = ownAssignment(e);
        PurchaseOrder home = a.getLineItem().getPurchaseOrder();
        YearMonth from = month(req.fromMonth(), "fromMonth"), to = month(req.toMonth(), "toMonth");
        if (to.isBefore(from)) throw ApiException.rule("The last month is before the first.", Map.of("toMonth", "Choose " + label(from) + " or later."));
        LocalDate start = from.atDay(1), end = to.atEndOfMonth();

        // only months the person is on their line
        LocalDate[] w = window(e, a);
        if (from.isBefore(YearMonth.from(w[0])) || (w[1] != null && to.isAfter(YearMonth.from(w[1]))))
            throw ApiException.rule("Outside " + e.getFullName() + "'s time on " + home.getPoNumber() + " line " + a.getLineItem().getLineNumber() + ".",
                    Map.of("fromMonth", "They are on it from " + w[0] + (w[1] == null ? "" : " to " + w[1]) + "; choose months in that time."));
        LocalDate segFrom = ProRata.max(start, w[0]), segTo = ProRata.minOpen(end, w[1]);

        // one split at a time
        for (CostSplit s : splits.findByEmployeeIdOrderByStartDateDescIdDesc(e.getId()))
            if (s.isActive() && !s.getStartDate().isAfter(end) && !s.getEndDate().isBefore(start))
                throw ApiException.conflict("Overlaps the cost split for " + months(s) + ". End or cancel that one first.",
                        Map.of("fromMonth", "Already split for " + months(s) + "."));

        // invoices already issued with this person in those months would no longer match
        List<String> locked = lockedMonths(e, from, to);
        if (!locked.isEmpty())
            throw ApiException.rule("Already invoiced: " + String.join(", ", locked) + ". Delete those invoices first, or start the split after them.",
                    Map.of("fromMonth", "Invoiced: " + String.join(", ", locked)));

        // the shares: different lines, each more than zero, adding up to the unit price
        BigDecimal price = a.getMonthlyRate().setScale(2, RoundingMode.HALF_UP);
        Set<Long> seen = new HashSet<>();
        BigDecimal sum = BigDecimal.ZERO;
        boolean other = false;
        List<PoLineItem> lines = new ArrayList<>();
        for (int i = 0; i < req.shares().size(); i++) {
            ShareInput in = req.shares().get(i);
            PoLineItem li = lineItems.findById(in.lineItemId()).orElseThrow(() -> ApiException.rule("PO line not found.",
                    Map.of("shares", "One of the PO lines no longer exists.")));
            PurchaseOrder po = li.getPurchaseOrder();
            String where = po.getPoNumber() + " line " + li.getLineNumber();
            if (!ClientService.sameClient(a.getLineItem().getPurchaseOrder().getProject(), po.getProject()))
                throw ApiException.rule(where + " belongs to another client.", Map.of("shares", where + " belongs to " + Objects.toString(po.getProject().getClientName(), "no client") + ": a cost can only be split over the same client's POs."));
            if (!seen.add(li.getId())) throw ApiException.rule(where + " is listed twice.", Map.of("shares", where + " is listed twice."));
            if (in.amount().signum() <= 0) throw ApiException.rule("Each share must be more than zero.", Map.of("shares", where + ": enter more than zero."));
            if (in.amount().scale() > 2 && in.amount().stripTrailingZeros().scale() > 2)
                throw ApiException.rule("Amounts have at most 2 decimals.", Map.of("shares", where + ": at most 2 decimals."));
            if (!li.getId().equals(a.getLineItem().getId())) {
                other = true;
                if (!Objects.equals(po.getCurrency(), home.getCurrency()))
                    throw ApiException.rule(where + " is in " + po.getCurrency() + ".", Map.of("shares", "Only POs in " + home.getCurrency() + " can share this cost."));
                if (po.getStatus() == PoStatus.CLOSED)
                    throw ApiException.rule(po.getPoNumber() + " is closed.", Map.of("shares", po.getPoNumber() + " is closed."));
                if (po.getStartDate().isAfter(segFrom) || (segTo != null && po.getEndDate().isBefore(segTo)) || (segTo == null && po.getEndDate().isBefore(end)))
                    throw ApiException.rule(po.getPoNumber() + " doesn't cover " + label(from, to) + ".",
                            Map.of("shares", po.getPoNumber() + " runs " + po.getStartDate() + " to " + po.getEndDate() + "; it must cover " + segFrom + " to " + (segTo == null ? end : segTo) + "."));
            }
            sum = sum.add(in.amount());
            lines.add(li);
        }
        if (!other) throw ApiException.rule("Add at least one other PO line.", Map.of("shares", "Add at least one PO line other than " + home.getPoNumber() + " line " + a.getLineItem().getLineNumber() + "."));
        if (sum.compareTo(price) != 0)
            throw ApiException.rule("The shares add up to " + money(sum) + "; they must add up to the unit price " + money(price) + " " + home.getCurrency() + ".",
                    Map.of("shares", "Total " + money(sum) + " of " + money(price) + " (" + (sum.compareTo(price) < 0 ? money(price.subtract(sum)) + " left" : money(sum.subtract(price)) + " too much") + ")."));

        CostSplit s = new CostSplit(e, a, start, end, price, blank(req.note()), AuditService.currentUser());
        BigDecimal used = BigDecimal.ZERO;
        for (int i = 0; i < lines.size(); i++) {
            BigDecimal amount = req.shares().get(i).amount().setScale(2, RoundingMode.HALF_UP);
            BigDecimal f = i == lines.size() - 1 ? BigDecimal.ONE.subtract(used) : amount.divide(price, 10, RoundingMode.HALF_UP);
            used = used.add(f);
            s.addShare(new CostSplitShare(lines.get(i), f, amount));
        }
        splits.save(s);
        record(s, "COST_SPLIT_ADDED", "Cost split " + label(from, to) + ": " + describe(s)
                + (s.getNote() == null ? "" : ". Note: " + s.getNote()));
        return dto(s, invoicedMonths(e));
    }

    /** Ends the split earlier: lastMonth is its new last month. */
    @Transactional
    public CostSplitDto stop(Long employeePk, Long splitId, StopRequest req) {
        Employee e = employee(employeePk);
        CostSplit s = activeSplit(e, splitId);
        YearMonth last = month(req.lastMonth(), "lastMonth"), first = YearMonth.from(s.getStartDate()), oldLast = YearMonth.from(s.getEndDate());
        if (last.isBefore(first) || !last.isBefore(oldLast))
            throw ApiException.rule("Choose a month from " + label(first) + " to " + label(oldLast.minusMonths(1)) + ".",
                    Map.of("lastMonth", first.equals(oldLast) ? "It's one month only: cancel it instead." : "From " + label(first) + " to " + label(oldLast.minusMonths(1)) + "."));
        List<String> locked = lockedMonths(e, last.plusMonths(1), oldLast);
        if (!locked.isEmpty())
            throw ApiException.rule("Already invoiced: " + String.join(", ", locked) + ".", Map.of("lastMonth", "Invoiced with the split: " + String.join(", ", locked) + "."));
        String before = months(s);
        s.setEndDate(last.atEndOfMonth());
        record(s, "COST_SPLIT_SHORTENED", "Cost split " + before + " now ends after " + label(last) + " (" + describe(s) + ")");
        return dto(s, invoicedMonths(e));
    }

    @Transactional
    public CostSplitDto cancel(Long employeePk, Long splitId, CancelRequest req) {
        Employee e = employee(employeePk);
        CostSplit s = activeSplit(e, splitId);
        String why = req.reason() == null ? "" : req.reason().trim();
        if (why.isEmpty()) throw ApiException.rule("Give the reason for cancelling.", Map.of("reason", "Give the reason for cancelling."));
        List<String> locked = lockedMonths(e, YearMonth.from(s.getStartDate()), YearMonth.from(s.getEndDate()));
        if (!locked.isEmpty())
            throw ApiException.rule("Already invoiced with the split: " + String.join(", ", locked) + ". End it after the last invoiced month instead.",
                    Map.of("reason", "Invoiced: " + String.join(", ", locked)));
        s.cancel(why, AuditService.currentUser());
        record(s, "COST_SPLIT_CANCELLED", "Cost split " + months(s) + " cancelled (" + describe(s) + "). Reason: " + why);
        return dto(s, invoicedMonths(e));
    }

    // ------------------------------------------------------------------ helpers

    private Employee employee(Long pk) {
        return employees.findById(pk).orElseThrow(() -> ApiException.notFound("Employee " + pk + " not found."));
    }

    private PoAssignment ownAssignment(Employee e) {
        return assignments.findFirstByEmployeeIdAndActiveTrue(e.getId()).orElseThrow(() -> ApiException.rule(
                e.getFullName() + " is not on a PO line now, so there is no cost to split."));
    }

    private CostSplit activeSplit(Employee e, Long splitId) {
        CostSplit s = splits.findById(splitId).filter(x -> x.getEmployee().getId().equals(e.getId()))
                .orElseThrow(() -> ApiException.notFound("Cost split " + splitId + " not found."));
        if (!s.isActive()) throw ApiException.rule("This cost split was cancelled.");
        return s;
    }

    /** First and last day the person is billed on their own line (last = null when open). */
    private static LocalDate[] window(Employee e, PoAssignment a) {
        PurchaseOrder po = a.getLineItem().getPurchaseOrder();
        LocalDate from = ProRata.billingStart(a.getStartDate(), po.getStartDate());
        LocalDate to = a.billableUntil();
        return new LocalDate[]{from, to};
    }

    /** Months with an issued invoice that bills this person's time. */
    private Set<YearMonth> invoicedMonths(Employee e) {
        Set<YearMonth> out = new HashSet<>();
        for (Invoice inv : com.poms.security.ClientVisibility.unrestricted(() -> invoices.findAll()))
            for (InvoiceLine l : inv.getLines())
                if (!"REWARD".equals(l.getLineType()) && e.getEmployeeId().equalsIgnoreCase(l.getEmployeeCode())) {
                    out.add(YearMonth.of(inv.getBillingYear(), inv.getBillingMonth()));
                    break;
                }
        return out;
    }

    private List<String> lockedMonths(Employee e, YearMonth from, YearMonth to) {
        List<String> out = new ArrayList<>();
        Set<YearMonth> inv = invoicedMonths(e);
        for (YearMonth y = from; !y.isAfter(to); y = y.plusMonths(1)) if (inv.contains(y)) out.add(label(y));
        return out;
    }

    /** History on the person and on every PO the split touches. */
    private void record(CostSplit s, String action, String text) {
        Employee e = s.getEmployee();
        audit.record(action, "Employee", e.getId(), e.getEmployeeId(), text);
        Map<Long, PoLineItem> pos = new LinkedHashMap<>();
        pos.put(s.getAssignment().getLineItem().getPurchaseOrder().getId(), s.getAssignment().getLineItem());
        for (CostSplitShare sh : s.getShares()) pos.putIfAbsent(sh.getLineItem().getPurchaseOrder().getId(), sh.getLineItem());
        for (PoLineItem li : pos.values())
            audit.record(action, "PurchaseOrder", li.getPurchaseOrder().getId(), li.getPurchaseOrder().getPoNumber() + " / line " + li.getLineNumber(),
                    e.getEmployeeId() + " " + e.getFullName() + ": " + text);
    }

    private String describe(CostSplit s) {
        List<BigDecimal> rates = shareRates(s.getAssignment().getMonthlyRate(), s.getShares());
        List<String> parts = new ArrayList<>();
        for (int i = 0; i < s.getShares().size(); i++) {
            CostSplitShare sh = s.getShares().get(i);
            parts.add(sh.getLineItem().getPurchaseOrder().getPoNumber() + " line " + sh.getLineItem().getLineNumber() + " "
                    + money(rates.get(i)) + " (" + pct(sh.getFraction()) + "%)");
        }
        return String.join(", ", parts) + " of unit price " + money(s.getAssignment().getMonthlyRate()) + " "
                + s.getAssignment().getLineItem().getPurchaseOrder().getCurrency();
    }

    private CostSplitDto dto(CostSplit s, Set<YearMonth> invoiced) {
        PoAssignment a = s.getAssignment();
        List<BigDecimal> rates = shareRates(a.getMonthlyRate(), s.getShares());
        List<ShareDto> shares = new ArrayList<>();
        for (int i = 0; i < s.getShares().size(); i++) {
            CostSplitShare sh = s.getShares().get(i);
            PoLineItem li = sh.getLineItem();
            shares.add(new ShareDto(li.getId(), li.getPurchaseOrder().getPoNumber(), li.getLineNumber(), li.getDescription(),
                    li.getPurchaseOrder().getProject().getName(), li.getId().equals(a.getLineItem().getId()),
                    pct(sh.getFraction()), rates.get(i), sh.getAmount()));
        }
        YearMonth from = YearMonth.from(s.getStartDate()), to = YearMonth.from(s.getEndDate());
        List<String> inv = new ArrayList<>();
        for (YearMonth y = from; !y.isAfter(to); y = y.plusMonths(1)) if (invoiced.contains(y)) inv.add(y.toString());
        return new CostSplitDto(s.getId(), s.getStatus(), from.toString(), to.toString(), s.getStartDate(), s.getEndDate(), from.equals(to),
                a.getMonthlyRate(), s.getUnitPrice(), a.getLineItem().getPurchaseOrder().getCurrency(), a.getLineItem().getId(),
                a.getLineItem().getPurchaseOrder().getPoNumber(), a.getLineItem().getLineNumber(), shares, inv, s.getNote(),
                s.getCreatedBy(), s.getCreatedAt(), s.getCancelReason(), s.getCancelledBy(), s.getCancelledAt());
    }

    private static YearMonth month(String text, String field) {
        try { return YearMonth.parse(text.trim()); }
        catch (DateTimeParseException | NullPointerException ex) {
            throw ApiException.rule("Choose a month.", Map.of(field, "Choose a month (YYYY-MM)."));
        }
    }

    private static String months(CostSplit s) { return label(YearMonth.from(s.getStartDate()), YearMonth.from(s.getEndDate())); }
    static String label(YearMonth y) { return y.format(MONTH); }
    static String label(YearMonth from, YearMonth to) { return from.equals(to) ? label(from) : label(from) + " – " + label(to); }
    static String money(BigDecimal v) { return String.format(Locale.ENGLISH, "%,.2f", v); }
    static double pct(BigDecimal fraction) { return fraction.multiply(BigDecimal.valueOf(100)).setScale(2, RoundingMode.HALF_UP).doubleValue(); }
    private static String blank(String s) { return s == null || s.isBlank() ? null : s.trim(); }
}
