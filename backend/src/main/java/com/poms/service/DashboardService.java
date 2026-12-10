package com.poms.service;

import com.poms.domain.*;
import com.poms.repository.PoAssignmentRepository;
import com.poms.repository.PurchaseOrderRepository;
import com.poms.repository.VacantPositionRepository;
import com.poms.web.dto.DashboardDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;
import java.util.function.BooleanSupplier;
import java.util.stream.Collectors;

/**
 * Module D - PO &amp; project dashboard.
 *
 * <p>Filtering happens at PO line item granularity: a line item is in the dataset when it matches
 * every supplied filter. Line metrics are then rolled up into PO rows, project rows and the
 * overall KPI cards, so typing a PO number recalculates every number on the page.</p>
 *
 * <ul>
 *   <li><b>Total value</b> - line item budget allocation.</li>
 *   <li><b>Utilized</b> - pro-rata cost actually consumed up to the system date.</li>
 *   <li><b>Committed</b> - utilized + forecast cost of current staff (to their LWD or PO end) +
 *       open vacancies (from their available date to PO end).</li>
 *   <li><b>Remaining</b> - total value - utilized (what is left right now); 0 for a closed PO.</li>
 *   <li><b>Remaining after plan</b> - total value - committed; 0 for a closed PO.</li>
 * </ul>
 */
@Service
public class DashboardService {

    private final PurchaseOrderRepository orders;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final PurchaseOrderService poService;
    private final ClockService clock;
    private final InvoiceService invoices;
    private final CostSplitService costSplits;
    private final com.poms.repository.PoLineChargeRepository lineCharges;

    public DashboardService(PurchaseOrderRepository orders, PoAssignmentRepository assignments,
                            VacantPositionRepository vacancies, PurchaseOrderService poService, ClockService clock,
                            InvoiceService invoices, CostSplitService costSplits,
                            com.poms.repository.PoLineChargeRepository lineCharges) {
        this.lineCharges = lineCharges;
        this.invoices = invoices;
        this.costSplits = costSplits;
        this.orders = orders; this.assignments = assignments; this.vacancies = vacancies;
        this.poService = poService; this.clock = clock;
    }

    @Transactional(readOnly = true)
    public DashboardResponse build(DashboardFilter f) {
        LocalDate today = clock.today();
        List<PoAssignment> all = assignments.findAllWithDetails();
        Map<Long, List<PoAssignment>> byLine = all.stream()
                .collect(Collectors.groupingBy(a -> a.getLineItem().getId()));
        CostSplitService.Plan plan = costSplits.plan();
        Map<Long, PoAssignment> byId = all.stream().collect(Collectors.toMap(PoAssignment::getId, a -> a));
        Map<Long, List<VacantPosition>> openByLine = vacancies.findAllWithDetails().stream()
                .filter(v -> v.getStatus().isLive() && v.hasPo())
                .collect(Collectors.groupingBy(v -> v.getLineItem().getId()));
        Map<Long, PurchaseOrderService.SlotUsage> usage = poService.slotUsage();
        // charges billed on a line without a candidate count like a person on it
        Map<Long, List<PoLineCharge>> chargesByLine = lineCharges.findAllWithDetails().stream()
                .collect(Collectors.groupingBy(c -> c.getLineItem().getId()));

        List<PoRow> poRows = new ArrayList<>();
        for (PurchaseOrder po : orders.findAllWithDetails()) {
            List<LineRow> lines = new ArrayList<>();
            for (PoLineItem li : po.getLineItems()) {
                List<PoAssignment> as = byLine.getOrDefault(li.getId(), List.of());
                List<VacantPosition> vs = openByLine.getOrDefault(li.getId(), List.of());
                if (!matches(f, po, li, as, vs)) continue;
                // people on other lines whose cost split charges part of their unit price to this line
                List<PoAssignment> guests = plan.guestAssignments(li.getId()).stream().map(byId::get).filter(Objects::nonNull).toList();
                lines.add(lineRow(po, li, as, guests, vs, usage, today, plan, chargesByLine.getOrDefault(li.getId(), List.of())));
            }
            if (lines.isEmpty()) continue;
            // Filtering by a project that shares this PO (e.g. "Cash 25-2" on a "Cash" PO): show it under that project.
            Project shown = po.getProject();
            if (has(f.project()) && !projectMatch(shown, f.project())) {
                shown = po.getLineItems().stream().flatMap(li -> byLine.getOrDefault(li.getId(), List.of()).stream())
                        .map(PoAssignment::getProject).filter(p -> p != null && projectMatch(p, f.project()))
                        .findFirst().orElse(shown);
            }
            poRows.add(new PoRow(po.getId(), po.getPoNumber(), shown.getId(), shown.getName(),
                    po.displayStatus(today), po.getCurrency(), po.getStartDate(), po.getEndDate(),
                    sum(lines.stream().map(LineRow::metrics).toList()), lines, po.getSpocName()));
        }

        Map<Long, List<PoRow>> byProject = poRows.stream()
                .collect(Collectors.groupingBy(PoRow::projectId, LinkedHashMap::new, Collectors.toList()));
        Map<Long, String> clients = new HashMap<>();
        orders.findAllWithDetails().forEach(p -> clients.putIfAbsent(p.getProject().getId(), Objects.toString(p.getProject().getClientName(), "")));
        assignments.findAllWithDetails().stream().map(PoAssignment::getProject).filter(Objects::nonNull)
                .forEach(p -> clients.putIfAbsent(p.getId(), Objects.toString(p.getClientName(), "")));
        List<ProjectRow> projectRows = byProject.entrySet().stream()
                .map(en -> new ProjectRow(en.getKey(), en.getValue().get(0).projectName(), clients.get(en.getKey()),
                        en.getValue().size(), sum(en.getValue().stream().map(PoRow::metrics).toList())))
                .sorted(Comparator.comparing(ProjectRow::projectName))
                .toList();

        int lineCount = poRows.stream().mapToInt(p -> p.lineItems().size()).sum();
        Totals totals = new Totals(projectRows.size(), poRows.size(), lineCount,
                sum(poRows.stream().map(PoRow::metrics).toList()));
        return new DashboardResponse(today, !f.isEmpty(), totals, projectRows, poRows,
                // the revenue panel is on the Dashboard only; the PO and Projects pages reuse the rest of this data
                com.poms.security.Access.can(Permission.SEE_DASHBOARD) ? revenue(f, poRows, today) : null,
                facets(f, byLine, openByLine));
    }

    // ------------------------------------------------------------------ filter drop-downs

    /** Each drop-down lists what the lines matching every other filter have (its own selection is left out). */
    private Facets facets(DashboardFilter f, Map<Long, List<PoAssignment>> byLine, Map<Long, List<VacantPosition>> openByLine) {
        DashboardFilter noPo = new DashboardFilter(f.q(), null, f.project(), f.lineItem(), f.employeeId(), f.status(), f.month(), f.spoc());
        DashboardFilter noProject = new DashboardFilter(f.q(), f.poNumber(), null, f.lineItem(), f.employeeId(), f.status(), f.month(), f.spoc());
        DashboardFilter noSpoc = new DashboardFilter(f.q(), f.poNumber(), f.project(), f.lineItem(), f.employeeId(), f.status(), f.month(), null);
        DashboardFilter noStatus = new DashboardFilter(f.q(), f.poNumber(), f.project(), f.lineItem(), f.employeeId(), null, f.month(), f.spoc());
        Map<String, Set<Long>> poNumbers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER), projectNames = new TreeMap<>(String.CASE_INSENSITIVE_ORDER),
                spocs = new TreeMap<>(String.CASE_INSENSITIVE_ORDER), statuses = new LinkedHashMap<>();
        for (String s : List.of("HIRED", "RESIGNING", "RESIGNED", "VACANT")) statuses.put(s, new HashSet<>());
        for (PurchaseOrder po : orders.findAllWithDetails()) {
            for (PoLineItem li : po.getLineItems()) {
                List<PoAssignment> as = byLine.getOrDefault(li.getId(), List.of());
                List<VacantPosition> vs = openByLine.getOrDefault(li.getId(), List.of());
                if (matches(noPo, po, li, as, vs)) poNumbers.computeIfAbsent(po.getPoNumber(), k -> new HashSet<>()).add(po.getId());
                if (matches(noProject, po, li, as, vs)) {
                    // a project sees its own POs and the POs its people or vacancies are on
                    projectNames.computeIfAbsent(po.getProject().getName(), k -> new HashSet<>()).add(po.getId());
                    as.stream().map(PoAssignment::getProject).filter(Objects::nonNull)
                            .forEach(p -> projectNames.computeIfAbsent(p.getName(), k -> new HashSet<>()).add(po.getId()));
                    vs.stream().map(VacantPosition::getProject).filter(Objects::nonNull)
                            .forEach(p -> projectNames.computeIfAbsent(p.getName(), k -> new HashSet<>()).add(po.getId()));
                }
                if (matches(noSpoc, po, li, as, vs))
                    spocs.computeIfAbsent(po.getSpocName() == null ? "none" : po.getSpocName(), k -> new HashSet<>()).add(po.getId());
                if (matches(noStatus, po, li, as, vs))
                    for (String s : statuses.keySet()) if (statusMatch(s, as, vs)) statuses.get(s).add(po.getId());
            }
        }
        statuses.values().removeIf(Set::isEmpty);
        return new Facets(facetList(poNumbers), facetList(projectNames), facetList(spocs), facetList(statuses));
    }

    private static List<FacetValue> facetList(Map<String, Set<Long>> m) {
        return m.entrySet().stream().map(e -> new FacetValue(e.getKey(), e.getValue().size())).toList();
    }

    // ------------------------------------------------------------------ per line item

    private LineRow lineRow(PurchaseOrder po, PoLineItem li, List<PoAssignment> as, List<PoAssignment> guests, List<VacantPosition> vs,
                            Map<Long, PurchaseOrderService.SlotUsage> usage, LocalDate today, CostSplitService.Plan plan,
                            List<PoLineCharge> charges) {
        BigDecimal utilized = BigDecimal.ZERO;
        BigDecimal forecast = BigDecimal.ZERO;
        long active = 0, resigning = 0;
        List<EmployeeChip> chips = new ArrayList<>();
        record Use(PoAssignment a, LocalDate from, LocalDate to, BigDecimal rate, BigDecimal used, BigDecimal ahead) {}
        List<Use> uses = new ArrayList<>();

        // the people on the line, then those on other lines whose cost split charges part of their price here
        List<PoAssignment> everyone = new ArrayList<>(as);
        everyone.addAll(guests);
        for (PoAssignment a : everyone) {
            Employee e = a.getEmployee();
            boolean onLine = a.getLineItem().getId().equals(li.getId());
            PurchaseOrder own = a.getLineItem().getPurchaseOrder();
            LocalDate start = ProRata.billingStart(a.getStartDate(), own.getStartDate());
            LocalDate end = ProRata.minOpen(ProRata.minOpen(a.getEndDate(), e.getLastWorkingDay()), own.getEndDate());
            // only the time charged to this line (a cost split moves some of it to other lines)
            List<CostSplitService.Charge> here = plan.chargesOn(a, start, end, li.getId());
            if (here.isEmpty() && !onLine) continue;
            BigDecimal used = BigDecimal.ZERO, ahead = BigDecimal.ZERO;
            for (CostSplitService.Charge c : here) {
                used = used.add(ProRata.amountBetween(c.rate(), c.from(), ProRata.minOpen(c.to(), today)));
                if (a.isActive()) ahead = ahead.add(ProRata.amountBetween(c.rate(), ProRata.max(c.from(), today.plusDays(1)), c.to()));
            }
            utilized = utilized.add(used);
            forecast = forecast.add(ahead);
            if (a.isActive() && onLine) {
                if (e.getStatus() == EmployeeStatus.RESIGNING) resigning++; else active++;
                chips.add(new EmployeeChip(e.getId(), e.getEmployeeId(), e.getFullName(), e.getStatus().name(), e.getLastWorkingDay()));
            }
            if (onLine) uses.add(new Use(a, start, end, a.getMonthlyRate(), used, ahead));
            else uses.add(new Use(a, here.get(0).from(), here.get(here.size() - 1).to(), here.get(0).rate(), used, ahead));
        }
        // Who used this line and how much (current people first, then past ones by most recent).
        // Share = what the person has used so far as a % of the line's budget: 0% when nothing was billed yet,
        // and the people's shares add up to the line's utilisation %.
        final BigDecimal lineBudget = li.getAllocatedAmount() == null ? BigDecimal.ZERO : li.getAllocatedAmount();
        List<LineUser> users = uses.stream()
                .sorted(Comparator.comparing((Use u) -> !u.a().isActive()).thenComparing(Use::from, Comparator.reverseOrder()))
                .map(u -> {
                    Employee e = u.a().getEmployee();
                    double share = lineBudget.signum() <= 0 ? 0 : u.used().multiply(BigDecimal.valueOf(100))
                            .divide(lineBudget, 1, RoundingMode.HALF_UP).doubleValue();
                    return new LineUser(u.a().getId(), e.getId(), e.getEmployeeId(), e.getFullName(), e.getStatus().name(), u.a().isActive(),
                            u.from(), u.to(), u.rate(), u.used(), u.ahead(), share, u.a().getStartDate());
                }).toList();
        for (PoLineCharge c : charges) {
            utilized = utilized.add(ProRata.amountBetween(c.getMonthlyAmount(), c.getStartDate(), ProRata.minOpen(c.getEndDate(), today)));
            forecast = forecast.add(ProRata.amountBetween(c.getMonthlyAmount(), ProRata.max(c.getStartDate(), today.plusDays(1)), c.getEndDate()));
        }
        List<VacancyChip> vacancyChips = new ArrayList<>();
        for (VacantPosition v : vs) {
            LocalDate from = ProRata.max(ProRata.max(v.getAvailableFrom(), po.getStartDate()), today.plusDays(1));
            // on hold: the slot stays reserved but no hire is planned, so nothing is forecast for it
            // replacing someone whose last working day isn't set yet: they are still billed, nothing to plan until it is
            if (v.getStatus() == VacancyStatus.OPEN && !v.waitsForLeaverDate()) forecast = forecast.add(ProRata.amountBetween(v.getMonthlyRate(), from, po.getEndDate()));
            vacancyChips.add(new VacancyChip(v.getId(), v.getRole(), v.getAvailableFrom(),
                    v.getVacatedBy() == null ? null : v.getVacatedBy().getEmployeeId(), v.getMonthlyRate(), v.getStatus() == VacancyStatus.ON_HOLD));
        }
        chips.sort(Comparator.comparing(EmployeeChip::employeeId));
        BigDecimal committed = utilized.add(forecast);
        // a closed PO has nothing left to bill: its unused value is not "remaining" (until it is reopened)
        Metrics m = metrics(li.getAllocatedAmount(), utilized, committed, active, resigning, vs.size(), po.getStatus() == PoStatus.CLOSED);
        return new LineRow(li.getId(), li.getLineNumber(), li.getDescription(), li.getMonthlyRate(), li.getHeadcount(),
                PurchaseOrderService.available(li, usage), m, chips, vacancyChips, users, PurchaseOrderService.budgetIfSeen(li.getPositionBudget()));
    }

    // ------------------------------------------------------------------ filtering

    private static boolean matches(DashboardFilter f, PurchaseOrder po, PoLineItem li, List<PoAssignment> as, List<VacantPosition> vs) {
        List<BooleanSupplier> checks = new ArrayList<>();
        // SPOC: any of the comma-separated names; "none" = POs without a SPOC
        if (has(f.spoc())) checks.add(() -> tokens(f.spoc()).stream().anyMatch(t -> t.equalsIgnoreCase("none")
                ? po.getSpocName() == null : t.equalsIgnoreCase(Objects.requireNonNullElse(po.getSpocName(), ""))));
        if (has(f.poNumber())) checks.add(() -> tokens(f.poNumber()).stream().anyMatch(t -> like(po.getPoNumber(), t)));
        if (has(f.project())) checks.add(() -> projectMatch(po.getProject(), f.project())
                || as.stream().anyMatch(a -> a.getProject() != null && projectMatch(a.getProject(), f.project()))
                || vs.stream().anyMatch(v -> v.getProject() != null && projectMatch(v.getProject(), f.project())));
        if (has(f.lineItem())) checks.add(() ->like(li.getLineNumber(), f.lineItem()) || like(li.getDescription(), f.lineItem()));
        if (has(f.employeeId())) checks.add(() ->as.stream().anyMatch(a -> like(a.getEmployee().getEmployeeId(), f.employeeId())));
        if (has(f.status())) checks.add(() -> tokens(f.status()).stream().anyMatch(t -> statusMatch(t.toUpperCase(Locale.ROOT), as, vs)));
        if (has(f.q())) checks.add(() ->like(po.getPoNumber(), f.q()) || like(po.getProject().getName(), f.q())
                || like(po.getSpocName(), f.q()) || like(po.getProject().getClientName(), f.q()) || like(li.getLineNumber(), f.q()) || like(li.getDescription(), f.q())
                || as.stream().anyMatch(a -> like(a.getEmployee().getEmployeeId(), f.q()) || like(a.getEmployee().getFullName(), f.q())));
        return checks.stream().allMatch(BooleanSupplier::getAsBoolean);
    }

    /** Any of the comma-separated project values: exact name, id, or (single value) a partial name/client match. */
    private static boolean projectMatch(Project p, String filter) {
        List<String> ts = tokens(filter);
        if (ts.size() > 1) return ts.stream().anyMatch(t -> p.getName().equalsIgnoreCase(t) || String.valueOf(p.getId()).equals(t));
        String needle = filter.trim();
        return like(p.getName(), needle) || like(p.getClientName(), needle) || String.valueOf(p.getId()).equals(needle);
    }

    static List<String> tokens(String s) {
        if (s == null) return List.of();
        return Arrays.stream(s.split(",")).map(String::trim).filter(t -> !t.isEmpty()).toList();
    }

    /** Month revenue on exactly the lines the dashboard shows (same pro-rata rules as the invoice). */
    private Revenue revenue(DashboardFilter f, List<PoRow> poRows, LocalDate today) {
        YearMonth ym;
        try { ym = has(f.month()) ? YearMonth.parse(f.month().trim()) : YearMonth.from(today); }
        catch (Exception e) { ym = YearMonth.from(today); }
        Set<String> keys = new HashSet<>();
        poRows.forEach(po -> po.lineItems().forEach(li -> keys.add(po.poNumber() + "#" + li.lineNumber())));
        // With a project filter, count only people of the matching projects (a shared PO also has other projects' people).
        Set<String> projectNames = new HashSet<>();
        if (has(f.project())) {
            orders.findAllWithDetails().forEach(po -> { if (projectMatch(po.getProject(), f.project())) projectNames.add(po.getProject().getName()); });
            assignments.findAllWithDetails().stream().map(PoAssignment::getProject).filter(Objects::nonNull)
                    .filter(p -> projectMatch(p, f.project())).forEach(p -> projectNames.add(p.getName()));
        }
        var preview = invoices.preview(new com.poms.web.dto.InvoiceDtos.InvoiceRequest(ym.getYear(), ym.getMonthValue(), null, null, null, null, null));
        var lines = preview.lines().stream()
                .filter(l -> keys.contains(l.poNumber() + "#" + l.lineNumber()))
                .filter(l -> !has(f.project()) || projectNames.contains(l.projectName()))
                .toList();
        BigDecimal amount = lines.stream().map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        Set<String> curs = lines.stream().map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::currency).filter(Objects::nonNull).collect(Collectors.toSet());
        return new Revenue(ym.getYear(), ym.getMonthValue(), amount, curs.size() == 1 ? curs.iterator().next() : (curs.isEmpty() ? null : "MIXED"),
                lines.size(), lines.stream().map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::employeeId).distinct().count(),
                lines.stream().filter(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::proRated).count(),
                lines.stream().filter(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::reward).count(),
                lines.stream().filter(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::reward).map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::amount).reduce(BigDecimal.ZERO, BigDecimal::add));
    }

    private static boolean statusMatch(String status, List<PoAssignment> as, List<VacantPosition> vs) {
        return switch (status) {
            case "VACANT", "VACANCY", "OPEN" -> !vs.isEmpty();
            case "RESIGNED" -> as.stream().anyMatch(a -> a.getEmployee().getStatus() == EmployeeStatus.RESIGNED);
            case "HIRED", "ACTIVE" -> as.stream().anyMatch(a -> a.isActive() && a.getEmployee().getStatus() == EmployeeStatus.HIRED);
            case "RESIGNING" -> as.stream().anyMatch(a -> a.isActive() && a.getEmployee().getStatus() == EmployeeStatus.RESIGNING);
            default -> true;
        };
    }

    private static boolean has(String s) { return s != null && !s.isBlank(); }

    private static boolean like(String hay, String needle) {
        return hay != null && hay.toLowerCase(Locale.ROOT).contains(needle.trim().toLowerCase(Locale.ROOT));
    }

    // ------------------------------------------------------------------ roll-ups

    /** @param closed the PO is closed: nothing is left on it, so remaining (now and after plan) is 0 */
    private static Metrics metrics(BigDecimal total, BigDecimal utilized, BigDecimal committed, long active, long resigning, long vacancies, boolean closed) {
        BigDecimal remaining = closed ? BigDecimal.ZERO : total.subtract(utilized);     // what is left right now
        BigDecimal afterPlan = closed ? BigDecimal.ZERO : total.subtract(committed);    // left at the PO end if current staff / vacancies are billed until then
        return metrics(total, utilized, committed, remaining, afterPlan, active, resigning, vacancies);
    }

    private static Metrics metrics(BigDecimal total, BigDecimal utilized, BigDecimal committed, BigDecimal remaining, BigDecimal afterPlan,
                                   long active, long resigning, long vacancies) {
        double pct = total.signum() == 0 ? 0 : utilized.multiply(BigDecimal.valueOf(100)).divide(total, 1, RoundingMode.HALF_UP).doubleValue();
        return new Metrics(scale(total), scale(utilized), scale(committed), scale(remaining), scale(afterPlan), pct, active, resigning, vacancies);
    }

    /** Roll-up: remaining is added up from the parts (not value - utilized), so closed POs add nothing to it. */
    private static Metrics sum(List<Metrics> list) {
        BigDecimal t = BigDecimal.ZERO, u = BigDecimal.ZERO, c = BigDecimal.ZERO, rem = BigDecimal.ZERO, after = BigDecimal.ZERO;
        long a = 0, r = 0, v = 0;
        for (Metrics m : list) {
            t = t.add(m.totalValue()); u = u.add(m.utilized()); c = c.add(m.committed());
            rem = rem.add(m.remaining()); after = after.add(m.remainingAfterPlan());
            a += m.activeEmployees(); r += m.resigningEmployees(); v += m.openVacancies();
        }
        return metrics(t, u, c, rem, after, a, r, v);
    }

    private static BigDecimal scale(BigDecimal b) { return b.setScale(2, RoundingMode.HALF_UP); }
}
