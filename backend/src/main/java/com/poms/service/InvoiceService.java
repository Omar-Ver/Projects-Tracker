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

    public InvoiceService(PoAssignmentRepository assignments, InvoiceRepository invoices, ProjectRepository projects,
                          SettingsService settings, AuditService audit, RewardService rewards,
                          PurchaseOrderRepository orders, ClockService clock) {
        this.orders = orders;
        this.clock = clock;
        this.assignments = assignments; this.invoices = invoices; this.projects = projects;
        this.settings = settings; this.audit = audit; this.rewards = rewards;
    }

    private record Row(Long lineItemId, InvoiceLineDto dto, boolean startsInMonth, boolean endsByResignation) {}

    @Transactional(readOnly = true)
    public InvoicePreview preview(InvoiceRequest req) {
        YearMonth ym = YearMonth.of(req.year(), req.month());
        LocalDate monthStart = ym.atDay(1);
        LocalDate monthEnd = ym.atEndOfMonth();
        String poFilter = req.poNumber() == null || req.poNumber().isBlank() ? null : req.poNumber().trim();
        String projectName = req.projectId() == null ? null
                : projects.findById(req.projectId()).map(Project::getName)
                .orElseThrow(() -> ApiException.rule("Unknown project.", Map.of("projectId", "Project not found.")));

        List<Row> rows = new ArrayList<>();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            PoLineItem li = a.getLineItem();
            PurchaseOrder po = li.getPurchaseOrder();
            if (poFilter != null && !po.getPoNumber().equalsIgnoreCase(poFilter)) continue;
            if (req.projectId() != null && !a.effectiveProject().getId().equals(req.projectId())) continue;

            Employee e = a.getEmployee();
            LocalDate from = ProRata.billingStart(a.getStartDate(), po.getStartDate());
            LocalDate lwdOrEnd = ProRata.minOpen(a.getEndDate(), e.getLastWorkingDay());
            LocalDate to = ProRata.minOpen(lwdOrEnd, po.getEndDate());
            ProRata.Window w = ProRata.window(ym, from, to);
            if (w == null) continue;

            BigDecimal amount = ProRata.amount(a.getMonthlyRate(), w.activeDays(), w.totalDays());
            boolean starts = w.from().isAfter(monthStart);
            boolean ends = w.to().isBefore(monthEnd);
            boolean resignationEnd = ends && e.getLastWorkingDay() != null && e.getLastWorkingDay().equals(w.to());
            String note = note(starts, ends, resignationEnd, a, e);
            if (w.from().isBefore(po.getStartDate())) note = join(note, "Before PO start (PO from " + po.getStartDate() + ")");
            rows.add(new Row(li.getId(), new InvoiceLineDto(po.getPoNumber(), a.effectiveProject().getName(), li.getLineNumber(),
                    li.getDescription(), e.getEmployeeId(), e.getFullName(), w.from(), w.to(), w.activeDays(), w.totalDays(),
                    a.getMonthlyRate(), amount, !w.fullMonth(), note, po.getCurrency()), starts, resignationEnd));
        }

        // Flag back-fill handovers: same line item, one person leaves and another starts within the month.
        Map<Long, List<Row>> byLine = rows.stream().collect(Collectors.groupingBy(Row::lineItemId));
        List<InvoiceLineDto> lines = new ArrayList<>();
        for (Row r : rows) {
            List<Row> peers = byLine.get(r.lineItemId());
            boolean handover = peers.stream().anyMatch(Row::endsByResignation) && peers.stream().anyMatch(Row::startsInMonth);
            InvoiceLineDto d = r.dto();
            if (handover && (r.endsByResignation() || r.startsInMonth())) {
                d = new InvoiceLineDto(d.poNumber(), d.projectName(), d.lineNumber(), d.lineDescription(), d.employeeId(),
                        d.employeeName(), d.periodFrom(), d.periodTo(), d.activeDays(), d.totalDays(), d.monthlyRate(),
                        d.amount(), d.proRated(), join(d.note(), "Backfill handover"), d.currency());
            }
            lines.add(d);
        }
        // One-time rewards granted for this month, under the same project / PO filters.
        for (RewardService.Billable b : rewards.billable(ym)) {
            if (poFilter != null && !b.po().getPoNumber().equalsIgnoreCase(poFilter)) continue;
            if (req.projectId() != null && !b.project().getId().equals(req.projectId())) continue;
            lines.add(b.line());
        }
        // monthly lines first, then each line's one-time rewards
        lines.sort(Comparator.comparing(InvoiceLineDto::poNumber).thenComparing(InvoiceLineDto::lineNumber)
                .thenComparing(InvoiceLineDto::reward).thenComparing(InvoiceLineDto::periodFrom).thenComparing(InvoiceLineDto::employeeId));
        return assemble(req.year(), req.month(), req.projectId(), projectName, poFilter, lines);
    }

    @Transactional
    public IssuedInvoice issue(InvoiceRequest req) {
        InvoicePreview p = preview(req);
        if (p.lines().isEmpty()) throw ApiException.rule("Nothing to invoice for " + YearMonth.of(req.year(), req.month()) + " with the selected filters.");
        if ("MIXED".equals(p.currency()))
            throw ApiException.rule("This selection mixes currencies. Filter by project or PO so the invoice has a single currency.");
        // PREFIX + YYYYMM + "-" + next free sequence (max + 1, so deleted invoices never cause a clash)
        String stem = settings.invoicePrefix() + String.format("%04d%02d-", req.year(), req.month());
        int seq = invoices.findNumbersStartingWith(stem).stream().map(n -> n.substring(stem.length()))
                .filter(s -> s.matches("\\d+")).mapToInt(Integer::parseInt).max().orElse(0) + 1;
        String number = stem + String.format("%03d", seq);
        Invoice inv = new Invoice(number, req.year(), req.month(), req.projectId(), p.poNumber(), p.total(), p.currency());
        for (InvoiceLineDto l : p.lines()) {
            inv.addLine(new InvoiceLine(l.poNumber(), l.lineNumber(), l.lineDescription(), l.employeeId(), l.employeeName(),
                    l.periodFrom(), l.periodTo(), l.activeDays(), l.totalDays(), l.monthlyRate(), l.amount())
                    .withMeta(l.kind(), l.rewardId(), l.note()));
        }
        invoices.save(inv);
        audit.record("INVOICE_ISSUED", "Invoice", inv.getId(), number, p.lines().size() + " line(s), total " + p.total() + " " + p.currency());
        return new IssuedInvoice(summary(inv), p);
    }

    /**
     * For a billing month: every PO with billable time (people or rewards), and how much of it the invoices already
     * issued for that month cover. Used to remind which POs still need invoicing.
     */
    @Transactional(readOnly = true)
    public MonthBillingState billingState(int year, int month) {
        InvoicePreview all = preview(new InvoiceRequest(year, month, null, null));
        Map<String, BigDecimal> billable = new LinkedHashMap<>();
        Map<String, Set<String>> people = new HashMap<>();
        for (InvoiceLineDto l : all.lines()) {
            billable.merge(l.poNumber(), l.amount(), BigDecimal::add);
            if (!"REWARD".equals(l.kind())) people.computeIfAbsent(l.poNumber(), k -> new HashSet<>()).add(l.employeeId());
        }
        Map<String, BigDecimal> invoiced = new HashMap<>();
        for (Invoice inv : invoices.findAll()) {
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
                    done.setScale(2, java.math.RoundingMode.HALF_UP), state));
        }
        out.sort(Comparator.comparing((PoBillingState p) -> p.projectName() == null ? "" : p.projectName()).thenComparing(PoBillingState::poNumber));
        return new MonthBillingState(year, month, out, none, partly);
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
                l.getNote(), inv.getCurrency(), l.getLineType(), l.getRewardId())).toList();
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
        return new InvoiceSummary(inv.getId(), inv.getInvoiceNumber(), inv.getBillingYear(), inv.getBillingMonth(), projectName,
                inv.getPoNumber(), inv.getTotalAmount(), inv.getCurrency(), inv.getLines().size(), inv.getIssuedAt());
    }

    private static String note(boolean starts, boolean ends, boolean resignationEnd, PoAssignment a, Employee e) {
        List<String> parts = new ArrayList<>();
        if (starts) parts.add(a.getStartDate().equals(e.getHireDate()) ? "Mid-month hire" : "Mid-month PO start");
        if (ends) parts.add(resignationEnd ? "Mid-month resignation (LWD)" : "Mid-month PO end");
        return parts.isEmpty() ? null : String.join(" · ", parts);
    }

    private static String join(String a, String b) { return a == null ? b : a + " · " + b; }
}
