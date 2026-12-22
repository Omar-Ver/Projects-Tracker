package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.InvoiceRepository;
import com.poms.repository.PoAssignmentRepository;
import com.poms.repository.ProjectRepository;
import com.poms.repository.PurchaseOrderRepository;
import com.poms.web.dto.InvoiceDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Module E - monthly invoice generator with pro-rata billing.
 *
 * <p>One invoice row per (employee assignment x billing month). The billable window is the overlap of
 * the billing month with [assignment start, min(assignment end, Last Working Day)] clipped to the PO
 * period. Because rows are per assignment, a mid-month resignation and its backfill on the same PO line
 * item naturally appear as two separate rows with their own date ranges and amounts.</p>
 */
@Service
public class InvoiceService {

    private final PoAssignmentRepository assignments;
    private final InvoiceRepository invoices;
    private final ProjectRepository projects;
    private final SettingsService settings;
    private final AuditService audit;
    private final RewardService rewards;
    private final PurchaseOrderRepository orders;
    private final ClockService clock;
    private final CostSplitService costSplits;
    private final LineChargeService lineCharges;
    private final WaitingForPoService waitingForPo;

    public InvoiceService(PoAssignmentRepository assignments, InvoiceRepository invoices, ProjectRepository projects,
                          SettingsService settings, AuditService audit, RewardService rewards,
                          PurchaseOrderRepository orders, ClockService clock, CostSplitService costSplits,
                          LineChargeService lineCharges, WaitingForPoService waitingForPo) {
        this.waitingForPo = waitingForPo;
        this.costSplits = costSplits;
        this.lineCharges = lineCharges;
        this.orders = orders;
        this.clock = clock;
        this.assignments = assignments; this.invoices = invoices; this.projects = projects;
        this.settings = settings; this.audit = audit; this.rewards = rewards;
    }

    private record Row(Long lineItemId, InvoiceLineDto dto, boolean startsInMonth, boolean endsByResignation) {}

    /** The draft to generate: POs already invoiced for the month are left out (they are back once that invoice is deleted). */
    @Transactional(readOnly = true)
    public InvoicePreview preview(InvoiceRequest req) {
        InvoicePreview p = preview(req, true, true);
        // someone without a PO belongs to none of the POs chosen; someone whose PO ended still belongs to it
        return p.withWaiting(waitingForPo.month(YearMonth.of(req.year(), req.month()), req.projectSet(), req.spocSet()).stream()
                .filter(w -> req.poSet().isEmpty() || w.poNumber() != null && req.poSet().contains(key(w.poNumber()))).toList());
    }

    /** Everything billable in the month, invoiced or not, without the checks (for the dashboard's revenue). */
    @Transactional(readOnly = true)
    public InvoicePreview billable(InvoiceRequest req) { return preview(req, false, false); }

    /** POs with an issued invoice for the month (upper case), with those invoice numbers. */
    private Map<String, Set<String>> invoicedPos(int year, int month) {
        Map<String, Set<String>> out = new TreeMap<>();
        // every invoice, also one shared with a client the user can't see: a PO must never be billed twice
        for (Invoice inv : com.poms.security.ClientVisibility.unrestricted(() -> invoices.findAll())) {
            if (inv.getBillingYear() != year || inv.getBillingMonth() != month) continue;
            for (InvoiceLine l : inv.getLines()) out.computeIfAbsent(key(l.getPoNumber()), k -> new TreeSet<>()).add(inv.getInvoiceNumber());
        }
        return out;
    }

    private InvoicePreview preview(InvoiceRequest req, boolean skipInvoiced, boolean withIssues) {
        Set<String> invoiced = skipInvoiced ? invoicedPos(req.year(), req.month()).keySet() : Set.of();
        YearMonth ym = YearMonth.of(req.year(), req.month());
        LocalDate monthStart = ym.atDay(1);
        LocalDate monthEnd = ym.atEndOfMonth();
        // filters: any of the chosen projects, POs and SPOCs (each empty = all)
        Set<Long> projectSet = req.projectSet();
        Set<String> poSet = req.poSet(), spocSet = req.spocSet();
        List<String> projectNames = new ArrayList<>();
        for (Long pid : projectSet) projectNames.add(projects.findById(pid).map(Project::getName)
                .orElseThrow(() -> ApiException.rule("Unknown project.", Map.of("projectId", "Project not found."))));
        // the invoice is "for" one project / PO only when exactly one is chosen
        Long oneProject = projectSet.size() == 1 ? projectSet.iterator().next() : null;
        String projectName = projectNames.size() == 1 ? projectNames.get(0) : null;
        String poFilter = poSet.size() == 1 ? (req.poNumber() != null && !req.poNumber().isBlank() ? req.poNumber().trim()
                : req.poNumbers().stream().filter(x -> x != null && !x.isBlank()).findFirst().get().trim()) : null;
        java.util.function.BiPredicate<PurchaseOrder, Project> wanted = (po, project) ->
                (poSet.isEmpty() || poSet.contains(po.getPoNumber().toUpperCase(Locale.ROOT)))
                && (projectSet.isEmpty() || projectSet.contains(project.getId()))
                && (spocSet.isEmpty() || spocSet.contains(spocOf(po, project)))
                && !invoiced.contains(key(po.getPoNumber()));

        List<com.poms.web.dto.InvoiceDtos.ActionNeeded> actions = new ArrayList<>();
        List<Row> rows = new ArrayList<>();
        CostSplitService.Plan plan = costSplits.plan();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            PoLineItem own = a.getLineItem();
            PurchaseOrder ownPo = own.getPurchaseOrder();
            Employee e = a.getEmployee();
            LocalDate from = ProRata.billingStart(a.getStartDate(), ownPo.getStartDate());
            LocalDate lwdOrEnd = ProRata.minOpen(a.getEndDate(), e.getLastWorkingDay());
            LocalDate to = a.billableUntil();   // the PO end too, unless entered on purpose for dates after it
            ProRata.Window w = ProRata.window(ym, from, to);
            if (w == null) continue;

            // a cost split bills parts of the unit price on other lines; otherwise this is one charge on the person's own line
            for (CostSplitService.Charge c : plan.charges(a, w.from(), w.to())) {
                PoLineItem li = c.line();
                PurchaseOrder po = li.getPurchaseOrder();
                boolean onOwnLine = li.getId().equals(own.getId());
                Project project = onOwnLine ? a.effectiveProject() : po.getProject();
                if (!wanted.test(po, project)) continue;
                ProRata.Window cw = ProRata.window(ym, c.from(), c.to());
                if (cw == null) continue;

                BigDecimal amount = ProRata.amount(c.rate(), cw.activeDays(), cw.totalDays());
                // the person's own start / end in the month (not where a split begins or ends)
                boolean starts = cw.from().equals(w.from()) && w.from().isAfter(monthStart);
                boolean ends = cw.to().equals(w.to()) && w.to().isBefore(monthEnd);
                boolean resignationEnd = ends && e.getLastWorkingDay() != null && e.getLastWorkingDay().equals(w.to());
                String note = note(starts, ends, resignationEnd, a, e);
                if (cw.from().isBefore(po.getStartDate())) note = join(note, "Before PO start (PO from " + po.getStartDate() + ")");
                if (cw.to().isAfter(po.getEndDate())) note = join(note, "After PO end (PO to " + po.getEndDate() + ")");
                if (c.isSplit()) note = join(note, splitNote(c, a, onOwnLine));
                // a cost split for one month is a one-off adjustment, for a period an ongoing one
                String adjustment = !c.isSplit() ? null
                        : YearMonth.from(c.split().getStartDate()).equals(YearMonth.from(c.split().getEndDate())) ? InvoiceLineDto.ONE_OFF : InvoiceLineDto.ONGOING;
                // "Net Monthly Pay" is always the unit price of this row's PO line item (a special price for the person, or
                // a cost split, never changes it); the amount is what this row bills for the period
                BigDecimal unitPrice = li.getMonthlyRate() != null ? li.getMonthlyRate() : c.rate();
                // a line never bills more than its own unit price (a special price doesn't change the sheets): what is above
                // it is left out and listed as an action until it is split onto another PO line
                if (c.missing().signum() > 0) {
                    BigDecimal left = ProRata.amount(c.requested(), cw.activeDays(), cw.totalDays()).subtract(amount);
                    actions.add(new com.poms.web.dto.InvoiceDtos.ActionNeeded(e.getId(), e.getEmployeeId(), e.getFullName(), po.getPoNumber(),
                            li.getLineNumber(), c.requested(), li.getMonthlyRate(), left, po.getCurrency(), cw.from(), cw.to()));
                }
                rows.add(new Row(li.getId(), new InvoiceLineDto(po.getPoNumber(), project.getName(), li.getLineNumber(),
                        li.getDescription(), e.getEmployeeId(), e.getFullName(), cw.from(), cw.to(), cw.activeDays(), cw.totalDays(),
                        unitPrice, amount, !cw.fullMonth(), note, po.getCurrency(), "SERVICE", null, adjustment),
                        starts && onOwnLine, resignationEnd && onOwnLine));
            }
        }

        // Flag back-fill handovers: same line item, one person leaves and another starts within the month.
        Map<Long, List<Row>> byLine = rows.stream().collect(Collectors.groupingBy(Row::lineItemId));
        List<InvoiceLineDto> lines = new ArrayList<>();
        for (Row r : rows) {
            List<Row> peers = byLine.get(r.lineItemId());
            boolean handover = peers.stream().anyMatch(Row::endsByResignation) && peers.stream().anyMatch(Row::startsInMonth);
            InvoiceLineDto d = r.dto();
            if (handover && (r.endsByResignation() || r.startsInMonth())) {
                d = d.withNote(join(d.note(), "Backfill handover"));
            }
            lines.add(d);
        }
        // One-time rewards granted for this month, under the same project / PO filters.
        for (RewardService.Billable b : rewards.billable(ym)) {
            if (!wanted.test(b.po(), b.project())) continue;
            lines.add(b.line());
        }
        // charges on a PO line without a candidate: billed like a person on that line, under the same filters
        for (LineChargeService.Billable b : lineCharges.billable(ym)) {
            if (!wanted.test(b.po(), b.project())) continue;
            lines.add(b.line());
        }
        // monthly lines first, then each line's one-time rewards
        lines.sort(Comparator.comparing(InvoiceLineDto::poNumber).thenComparing(InvoiceLineDto::lineNumber)
                .thenComparing(InvoiceLineDto::reward).thenComparing(InvoiceLineDto::periodFrom).thenComparing(InvoiceLineDto::employeeId));
        return assemble(req.year(), req.month(), oneProject, projectName, poFilter, lines).withActions(actions)
                .withIssues(withIssues ? issues(ym, lines) : List.of());
    }


    /**
     * PO lines on the draft that exceed their limit, one issue per line: over its budget by the end of the billing month (as
     * if the whole month had passed, so a start or reward later in the month already counts), and / or billing more this
     * month than its unit price x headcount. One-time rewards don't count towards the month: they are extra by design.
     */
    private List<PoIssue> issues(YearMonth ym, List<InvoiceLineDto> lines) {
        Map<String, BigDecimal> billed = new LinkedHashMap<>();
        for (InvoiceLineDto l : lines) {
            if (l.reward()) billed.putIfAbsent(lineKey(l.poNumber(), l.lineNumber()), BigDecimal.ZERO);
            else billed.merge(lineKey(l.poNumber(), l.lineNumber()), l.amount(), BigDecimal::add);
        }
        if (billed.isEmpty()) return List.of();
        Map<String, BigDecimal> toMonthEnd = usedThrough(ym, lines);
        List<PoIssue> out = new ArrayList<>();
        for (PurchaseOrder po : orders.findAll()) {
            for (PoLineItem li : po.getLineItems()) {
                String k = lineKey(po.getPoNumber(), li.getLineNumber());
                BigDecimal amount = billed.get(k);
                if (amount == null) continue;
                List<String> why = new ArrayList<>();
                BigDecimal used = toMonthEnd.getOrDefault(k, BigDecimal.ZERO), budget = li.getAllocatedAmount();
                boolean overBudget = budget != null && budget.signum() > 0 && used.subtract(budget).compareTo(new BigDecimal("0.05")) > 0;
                if (overBudget)
                    why.add("over its budget by the end of " + monthLabel(ym) + ": " + plain(used) + " billed through " + ym.atEndOfMonth()
                            + " of " + plain(budget) + " " + po.getCurrency() + " (" + plain(used.subtract(budget)) + " over)");
                if (li.getMonthlyRate() != null && li.getHeadcount() != null) {
                    BigDecimal limit = li.getMonthlyRate().multiply(li.getHeadcount()).setScale(2, java.math.RoundingMode.HALF_UP);
                    // a cent of rounding is not an overrun
                    if (amount.subtract(limit).compareTo(new BigDecimal("0.05")) > 0)
                        why.add("bills " + plain(amount) + " in " + monthLabel(ym) + ", above its monthly limit of " + plain(limit) + " ("
                                + plain(li.getMonthlyRate()) + " x " + li.getHeadcount().stripTrailingZeros().toPlainString() + ")");
                }
                if (why.isEmpty()) continue;
                out.add(new PoIssue(po.getPoNumber(), li.getLineNumber(), overBudget ? "LINE_OVER_LIMIT" : "LINE_OVER_MONTH", "HIGH",
                        "Line " + li.getLineNumber() + (li.getDescription() == null || li.getDescription().isBlank() ? "" : " (" + li.getDescription() + ")")
                                + " is " + String.join("; it also ", why) + "."));
            }
        }
        out.sort(Comparator.comparing(PoIssue::poNumber).thenComparing(PoIssue::lineNumber));
        return out;
    }

    /**
     * What each PO line of the draft bills from its PO's first billable month through the end of the billing month, as if
     * the whole month had already passed: someone starting or a reward later in the month counts already. The same
     * amounts as the monthly invoices (people, cost splits, rewards and charges on the line).
     */
    private Map<String, BigDecimal> usedThrough(YearMonth ym, List<InvoiceLineDto> lines) {
        Set<String> poKeys = lines.stream().map(l -> key(l.poNumber())).collect(Collectors.toSet());
        List<String> poNos = new ArrayList<>();
        YearMonth first = ym;
        for (PurchaseOrder po : orders.findAll()) {
            if (!poKeys.contains(key(po.getPoNumber()))) continue;
            poNos.add(po.getPoNumber());
            // a person can be billed on a PO from the month before it starts (ProRata.billingStart)
            YearMonth from = YearMonth.from(po.getStartDate()).minusMonths(1);
            if (from.isBefore(first)) first = from;
        }
        return usedThrough(ym, poNos, first);
    }

    private Map<String, BigDecimal> usedThrough(YearMonth ym, List<String> poNos, YearMonth first) {
        Map<String, BigDecimal> out = new HashMap<>();
        if (poNos.isEmpty()) return out;
        for (YearMonth y = first; !y.isAfter(ym); y = y.plusMonths(1))
            for (InvoiceLineDto l : preview(new InvoiceRequest(y.getYear(), y.getMonthValue(), null, null, null, poNos, null), false, false).lines())
                out.merge(lineKey(l.poNumber(), l.lineNumber()), l.amount(), BigDecimal::add);
        return out;
    }

    /**
     * What a PO line bills over its life through the end of the given month, as the monthly invoices would (people,
     * cost splits, rewards and charges; already invoiced months included). Used to check a line's budget.
     */
    public BigDecimal lineUsedThrough(PoLineItem li, YearMonth ym) {
        PurchaseOrder po = li.getPurchaseOrder();
        return usedThrough(ym, List.of(po.getPoNumber()), YearMonth.from(po.getStartDate()).minusMonths(1))
                .getOrDefault(lineKey(po.getPoNumber(), li.getLineNumber()), BigDecimal.ZERO);
    }

    /** What each line of these POs bills over its life through a month, by line id. */
    @Transactional(readOnly = true)
    public Map<Long, BigDecimal> usedByLine(Collection<PurchaseOrder> pos, YearMonth ym) {
        if (pos.isEmpty()) return Map.of();
        YearMonth first = pos.stream().map(p -> YearMonth.from(p.getStartDate()).minusMonths(1)).min(Comparator.naturalOrder()).orElse(ym);
        Map<String, BigDecimal> used = usedThrough(ym, pos.stream().map(PurchaseOrder::getPoNumber).toList(), first);
        Map<Long, BigDecimal> out = new HashMap<>();
        for (PurchaseOrder po : pos) for (PoLineItem li : po.getLineItems())
            out.put(li.getId(), used.getOrDefault(lineKey(po.getPoNumber(), li.getLineNumber()), BigDecimal.ZERO));
        return out;
    }

    /**
     * PO work entered for dates after its PO ended is billed only while its line stays within budget: refuses the entry
     * (rolling it back) when the line would bill more than its allocated amount through the later of the entry's end,
     * the PO end and this month (people still on the line count until the PO end, as the invoices would bill them).
     */
    @Transactional
    public void checkPastPoEndBudget(PoAssignment a) {
        if (!a.isBillPastPoEnd()) return;
        PoLineItem li = a.getLineItem();
        BigDecimal budget = li.getAllocatedAmount();
        if (budget == null || budget.signum() <= 0) return;
        PurchaseOrder po = li.getPurchaseOrder();
        YearMonth through = YearMonth.from(clock.today());
        for (LocalDate d : new LocalDate[] { a.getEndDate(), po.getEndDate() })
            if (d != null && YearMonth.from(d).isAfter(through)) through = YearMonth.from(d);
        BigDecimal used = lineUsedThrough(li, through);
        if (used.subtract(budget).compareTo(new BigDecimal("0.05")) > 0)
            throw ApiException.rule("Over the PO line's budget.", Map.of("endDate", "With this period " + po.getPoNumber() + " line " + li.getLineNumber()
                    + " would bill " + plain(used) + " of its " + plain(budget) + " " + po.getCurrency() + " budget (" + plain(used.subtract(budget))
                    + " over). Shorten the period, or add budget to the line first."));
    }

    private static String key(String poNumber) { return poNumber == null ? "" : poNumber.trim().toUpperCase(Locale.ROOT); }
    private static String lineKey(String poNumber, String line) { return key(poNumber) + "#" + (line == null ? "" : line.trim()); }
    private static String monthLabel(YearMonth ym) { return ym.getMonth().getDisplayName(java.time.format.TextStyle.FULL, Locale.ENGLISH) + " " + ym.getYear(); }

    /** The person is billed a price of their own, not their PO line's. */
    static boolean specialPrice(PoAssignment a) {
        BigDecimal line = a.getLineItem().getMonthlyRate();
        return a.getMonthlyRate() != null && line != null && a.getMonthlyRate().compareTo(line) != 0;
    }

    private static String plain(BigDecimal v) {
        return v == null ? "" : new java.text.DecimalFormat("#,##0.##").format(v);
    }

    /** The SPOC a PO line answers to: the PO's own, else its project's (upper case; "" when none). */
    static String spocOf(PurchaseOrder po, Project project) {
        String s = po.getSpocName() != null && !po.getSpocName().isBlank() ? po.getSpocName()
                : project != null && project.getSpocName() != null ? project.getSpocName() : "";
        return s.trim().toUpperCase(Locale.ROOT);
    }

    @Transactional
    public IssuedInvoice issue(InvoiceRequest req) {
        InvoicePreview p = preview(req, true, true);   // people still waiting for a PO are never invoiced
        if (p.lines().isEmpty()) {
            // a PO is invoiced once a month: what is left out was invoiced already
            Map<String, Set<String>> done = invoicedPos(req.year(), req.month());
            List<String> hit = preview(req, false, false).lines().stream().map(l -> key(l.poNumber())).distinct().filter(done::containsKey).sorted().toList();
            if (!hit.isEmpty())
                throw ApiException.conflict(hit.stream().map(k -> k + " (" + String.join(", ", done.get(k)) + ")").collect(Collectors.joining(", "))
                        + (hit.size() == 1 ? " is" : " are") + " already invoiced for " + monthLabel(YearMonth.of(req.year(), req.month()))
                        + ". Delete that invoice first to issue it again.", null);
        }
        if (p.lines().isEmpty()) throw ApiException.rule("Nothing to invoice for " + YearMonth.of(req.year(), req.month()) + " with the selected filters.");
        if ("MIXED".equals(p.currency()))
            throw ApiException.rule("This selection mixes currencies. Filter by project or PO so the invoice has a single currency.");
        // PREFIX + YYYYMM + "-" + next free sequence (max + 1, so deleted invoices never cause a clash)
        String stem = settings.invoicePrefix() + String.format("%04d%02d-", req.year(), req.month());
        int seq = invoices.findNumbersStartingWith(stem).stream().map(n -> n.substring(stem.length()))
                .filter(s -> s.matches("\\d+")).mapToInt(Integer::parseInt).max().orElse(0) + 1;
        String number = stem + String.format("%03d", seq);
        Invoice inv = new Invoice(number, req.year(), req.month(), p.projectId(), p.poNumber(), p.total(), p.currency());
        for (InvoiceLineDto l : p.lines()) {
            inv.addLine(new InvoiceLine(l.poNumber(), l.lineNumber(), l.lineDescription(), l.employeeId(), l.employeeName(),
                    l.periodFrom(), l.periodTo(), l.activeDays(), l.totalDays(), l.monthlyRate(), l.amount())
                    .withMeta(l.kind(), l.rewardId(), l.note()).withAdjustment(l.adjustment()));
        }
        invoices.save(inv);
        audit.record("INVOICE_ISSUED", "Invoice", inv.getId(), number, p.lines().size() + " line(s), total " + p.total() + " " + p.currency()
                + (p.issues().isEmpty() ? "" : "; issued with " + p.issues().size() + " warning(s): " + p.issues().stream().map(PoIssue::kind).distinct().collect(Collectors.joining(", "))));
        return new IssuedInvoice(summary(inv), p);
    }

    /**
     * For a billing month: every PO with billable time (people or rewards), and how much of it the invoices already
     * issued for that month cover. Used to remind which POs still need invoicing.
     */
    @Transactional(readOnly = true)
    public MonthBillingState billingState(int year, int month) {
        InvoicePreview all = preview(new InvoiceRequest(year, month, null, null, null, null, null), false, true);
        // lines billing over their monthly limit, per PO
        Map<String, Integer> issueCount = new HashMap<>();
        for (PoIssue i : all.issues()) issueCount.merge(i.poNumber().toUpperCase(Locale.ROOT), 1, Integer::sum);
        Map<String, BigDecimal> billable = new LinkedHashMap<>();
        Map<String, Set<String>> people = new HashMap<>();
        for (InvoiceLineDto l : all.lines()) {
            billable.merge(l.poNumber(), l.amount(), BigDecimal::add);
            if ("SERVICE".equals(l.kind())) people.computeIfAbsent(l.poNumber(), k -> new HashSet<>()).add(l.employeeId());
        }
        Map<String, BigDecimal> invoiced = new HashMap<>();
        for (Invoice inv : com.poms.security.ClientVisibility.unrestricted(() -> invoices.findAll())) {
            if (inv.getBillingYear() != year || inv.getBillingMonth() != month) continue;
            for (InvoiceLine l : inv.getLines()) invoiced.merge(l.getPoNumber().toUpperCase(Locale.ROOT), l.getAmount(), BigDecimal::add);
        }
        Map<String, PurchaseOrder> byNumber = new HashMap<>();
        for (PurchaseOrder po : orders.findAll()) byNumber.put(po.getPoNumber().toUpperCase(Locale.ROOT), po);
        List<PoBillingState> out = new ArrayList<>();
        int none = 0, partly = 0;
        for (Map.Entry<String, BigDecimal> en : billable.entrySet()) {
            if (en.getValue().signum() <= 0) continue;
            String key = en.getKey().toUpperCase(Locale.ROOT);
            PurchaseOrder po = byNumber.get(key);
            BigDecimal done = invoiced.getOrDefault(key, BigDecimal.ZERO);
            // a cent of rounding is not a gap
            String state = done.signum() == 0 ? "NOT_INVOICED" : done.compareTo(en.getValue().subtract(new BigDecimal("0.05"))) < 0 ? "PARTLY" : "INVOICED";
            if ("NOT_INVOICED".equals(state)) none++;
            if ("PARTLY".equals(state)) partly++;
            out.add(new PoBillingState(po == null ? null : po.getId(), en.getKey(), po == null ? null : po.getProject().getId(),
                    po == null ? null : po.getProject().getName(), po == null ? null : po.displayStatus(clock.today()), po == null ? null : po.getCurrency(),
                    people.getOrDefault(en.getKey(), Set.of()).size(), en.getValue().setScale(2, java.math.RoundingMode.HALF_UP),
                    done.setScale(2, java.math.RoundingMode.HALF_UP), state, issueCount.getOrDefault(key, 0)));
        }
        out.sort(Comparator.comparing((PoBillingState p) -> p.projectName() == null ? "" : p.projectName()).thenComparing(PoBillingState::poNumber));
        return new MonthBillingState(year, month, out, none, partly, waitingForPo.month(YearMonth.of(year, month), Set.of(), Set.of()).stream()
                .filter(w -> w.activeDays() > 0).map(WaitingLine::projectId).filter(Objects::nonNull).distinct().toList());
    }

    /** Deletes (voids) an issued invoice, e.g. one issued by mistake. Drafts are never stored. */
    @Transactional
    public void delete(Long id) {
        Invoice inv = invoices.findById(id).orElseThrow(() -> ApiException.notFound("Invoice " + id + " not found."));
        invoices.delete(inv);
        audit.record("INVOICE_DELETED", "Invoice", id, inv.getInvoiceNumber(), "total " + inv.getTotalAmount() + " " + inv.getCurrency());
    }

    @Transactional(readOnly = true)
    public List<InvoiceSummary> list() {
        return invoices.findAllByOrderByIssuedAtDesc().stream().map(this::summary).toList();
    }

    @Transactional(readOnly = true)
    public IssuedInvoice get(Long id) {
        Invoice inv = invoices.findWithLinesById(id).orElseThrow(() -> ApiException.notFound("Invoice " + id + " not found."));
        String projectName = inv.getProjectId() == null ? null : projects.findById(inv.getProjectId()).map(Project::getName).orElse(null);
        List<InvoiceLineDto> lines = inv.getLines().stream().map(l -> new InvoiceLineDto(l.getPoNumber(), null, l.getLineNumber(),
                l.getLineDescription(), l.getEmployeeCode(), l.getEmployeeName(), l.getPeriodFrom(), l.getPeriodTo(),
                l.getActiveDays(), l.getTotalDays(), l.getMonthlyRate(), l.getAmount(),
                !"REWARD".equals(l.getLineType()) && l.getActiveDays() != l.getTotalDays(),
                l.getNote(), inv.getCurrency(), l.getLineType(), l.getRewardId(), l.getAdjustment())).toList();
        return new IssuedInvoice(summary(inv), assemble(inv.getBillingYear(), inv.getBillingMonth(), inv.getProjectId(),
                projectName, inv.getPoNumber(), lines));
    }

    // ------------------------------------------------------------------ helpers

    private InvoicePreview assemble(int year, int month, Long projectId, String projectName, String poNumber,
                                    List<InvoiceLineDto> lines) {
        YearMonth ym = YearMonth.of(year, month);
        Map<String, List<InvoiceLineDto>> byPo = lines.stream()
                .collect(Collectors.groupingBy(InvoiceLineDto::poNumber, TreeMap::new, Collectors.toList()));
        List<PoSubtotal> subtotals = byPo.entrySet().stream().map(en -> new PoSubtotal(en.getKey(),
                en.getValue().get(0).projectName(), en.getValue().get(0).currency(), en.getValue().size(),
                en.getValue().stream().map(InvoiceLineDto::amount).reduce(BigDecimal.ZERO, BigDecimal::add))).toList();
        BigDecimal total = lines.stream().map(InvoiceLineDto::amount).reduce(BigDecimal.ZERO, BigDecimal::add).setScale(2);
        Set<String> currencies = lines.stream().map(InvoiceLineDto::currency).filter(Objects::nonNull).collect(Collectors.toSet());
        String currency = currencies.size() == 1 ? currencies.iterator().next() : (currencies.isEmpty() ? settings.currency() : "MIXED");
        return new InvoicePreview(year, month, ym.atDay(1), ym.atEndOfMonth(), ym.lengthOfMonth(), projectId, projectName,
                poNumber, currency, lines, subtotals, total);
    }

    private InvoiceSummary summary(Invoice inv) {
        String projectName = inv.getProjectId() == null ? null : projects.findById(inv.getProjectId()).map(Project::getName).orElse(null);
        // an invoice over several POs is labelled with them ("PO-1, PO-2 +3 more") rather than "all"
        String poLabel = inv.getPoNumber();
        if (poLabel == null) {
            List<String> pos = inv.getLines().stream().map(InvoiceLine::getPoNumber).filter(Objects::nonNull).distinct().sorted().toList();
            poLabel = pos.isEmpty() ? null : pos.size() <= 3 ? String.join(", ", pos)
                    : String.join(", ", pos.subList(0, 2)) + " +" + (pos.size() - 2) + " more";
        }
        Map<String, BigDecimal> perPo = new TreeMap<>();
        for (InvoiceLine l : inv.getLines()) if (l.getPoNumber() != null) perPo.merge(l.getPoNumber(), l.getAmount(), BigDecimal::add);
        return new InvoiceSummary(inv.getId(), inv.getInvoiceNumber(), inv.getBillingYear(), inv.getBillingMonth(), projectName,
                poLabel, inv.getTotalAmount(), inv.getCurrency(), inv.getLines().size(), inv.getIssuedAt(),
                inv.getProjectId(), perPo.entrySet().stream().map(e -> new InvoicedPo(e.getKey(), e.getValue())).toList());
    }

    private static String note(boolean starts, boolean ends, boolean resignationEnd, PoAssignment a, Employee e) {
        List<String> parts = new ArrayList<>();
        if (starts) parts.add(a.getStartDate().equals(e.getHireDate()) ? "Mid-month hire" : "Mid-month PO start");
        if (ends) parts.add(resignationEnd ? "Mid-month resignation (LWD)" : "Mid-month PO end");
        return parts.isEmpty() ? null : String.join(" · ", parts);
    }

    private static String join(String a, String b) { return a == null ? b : a + " · " + b; }

    /** On each row of a cost split: what part of the person's unit price this line carries. */
    private static String splitNote(CostSplitService.Charge c, PoAssignment a, boolean onOwnLine) {
        String pct = BigDecimal.valueOf(CostSplitService.pct(c.fraction())).stripTrailingZeros().toPlainString();
        String of = " of unit price " + CostSplitService.money(a.getMonthlyRate());
        return onOwnLine ? "Cost split: " + pct + "% here" + of + ", the rest on other PO lines"
                : "Cost split: " + pct + "%" + of + " (own line " + a.getLineItem().getPurchaseOrder().getPoNumber()
                  + " line " + a.getLineItem().getLineNumber() + ")";
    }
}
