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

    @org.springframework.beans.factory.annotation.Autowired private com.poms.security.ClientVisibility visibility;
    @org.springframework.beans.factory.annotation.Autowired private WaitingForPoService waitingForPo;

    private final PurchaseOrderRepository orders;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final PurchaseOrderService poService;
    private final ClockService clock;
    private final InvoiceService invoices;
    private final CostSplitService costSplits;
    private final com.poms.repository.PoLineChargeRepository lineCharges;
    private final com.poms.repository.EmployeeRepository employees;
    private final com.poms.repository.EmployeeRewardRepository rewards;

    public DashboardService(PurchaseOrderRepository orders, PoAssignmentRepository assignments,
                            VacantPositionRepository vacancies, PurchaseOrderService poService, ClockService clock,
                            InvoiceService invoices, CostSplitService costSplits,
                            com.poms.repository.PoLineChargeRepository lineCharges, com.poms.repository.EmployeeRepository employees,
                            com.poms.repository.EmployeeRewardRepository rewards) {
        this.rewards = rewards;
        this.employees = employees;
        this.lineCharges = lineCharges;
        this.invoices = invoices;
        this.costSplits = costSplits;
        this.orders = orders; this.assignments = assignments; this.vacancies = vacancies;
        this.poService = poService; this.clock = clock;
    }

    @Transactional(readOnly = true)
    public DashboardResponse build(DashboardFilter f) { return build(f, true); }

    /** @param withRevenue false: skip the month revenue card (it runs an invoice preview) */
    private DashboardResponse build(DashboardFilter f, boolean withRevenue) { return build(f, withRevenue, false); }

    /** The lines matching the filters, whichever parts of the Dashboard the user is given: only for working out totals from them. */
    DashboardResponse forTotals(DashboardFilter f) { return build(f, false, true); }

    /** @param whole true: for totals worked out on the server, so the project and PO rows are always there */
    private DashboardResponse build(DashboardFilter f, boolean withRevenue, boolean whole) {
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
        // one-time rewards are taken from the line they are billed on (also after the PO ended)
        Map<Long, List<EmployeeReward>> rewardsByLine = rewards.findAll().stream().filter(r -> r.getLineItem() != null)
                .collect(Collectors.groupingBy(r -> r.getLineItem().getId()));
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
                lines.add(lineRow(po, li, as, guests, vs, usage, today, plan, chargesByLine.getOrDefault(li.getId(), List.of()),
                        rewardsByLine.getOrDefault(li.getId(), List.of())));
            }
            if (lines.isEmpty()) continue;
            // Filtering by a project that shares this PO (e.g. "Cash 25-2" on a "Cash" PO): show it under that project.
            Project shown = po.getProject();
            if (has(f.project()) && !projectMatch(shown, f.project())) {
                shown = po.getLineItems().stream().flatMap(li -> byLine.getOrDefault(li.getId(), List.of()).stream())
                        .map(PoAssignment::getProject).filter(p -> p != null && projectMatch(p, f.project()))
                        .findFirst().orElse(shown);
            }
            // Same for a client filter: a shared PO shows under that client's project
            if (has(f.client()) && tokens(f.client()).stream().noneMatch(clientMatcher(shown))) {
                Project cur = shown;
                shown = po.getLineItems().stream().flatMap(li -> byLine.getOrDefault(li.getId(), List.of()).stream())
                        .map(PoAssignment::getProject).filter(p -> p != null && tokens(f.client()).stream().anyMatch(clientMatcher(p)))
                        .findFirst().orElse(cur);
            }
            poRows.add(new PoRow(po.getId(), po.getPoNumber(), shown.getId(), shown.getName(),
                    po.displayStatus(today), po.getCurrency(), po.getStartDate(), po.getEndDate(),
                    sum(lines.stream().map(LineRow::metrics).toList()), lines, po.getSpocName(),
                    (int) lines.stream().filter(DashboardService::overLimit).count()));
        }

        Map<Long, List<PoRow>> byProject = poRows.stream()
                .collect(Collectors.groupingBy(PoRow::projectId, LinkedHashMap::new, Collectors.toList()));
        Map<Long, String> clients = new HashMap<>();
        orders.findAllWithDetails().forEach(p -> clients.putIfAbsent(p.getProject().getId(), Objects.toString(p.getProject().getClientName(), "")));
        assignments.findAllWithDetails().stream().map(PoAssignment::getProject).filter(Objects::nonNull)
                .forEach(p -> clients.putIfAbsent(p.getId(), Objects.toString(p.getClientName(), "")));
        // people working without a running PO: no line has them
        Set<Long> onPo = all.stream().filter(PoAssignment::isActive).map(a -> a.getEmployee().getId()).collect(Collectors.toSet());
        List<WaitingForPoService.Stay> now = stays(f, poRows).stream().filter(s -> s.covers(today)).toList();
        List<WaitingForPoService.Stay> held = now.stream().filter(s -> s.ended() == null && !onPo.contains(s.employee().getId())).toList();
        Map<Long, Long> heldByProject = held.stream().filter(s -> s.project() != null).collect(Collectors.groupingBy(s -> s.project().getId(), Collectors.counting()));
        long leaving = held.stream().filter(s -> s.employee().getStatus() == EmployeeStatus.RESIGNING).count();
        WaitingPeople waitingPeople = new WaitingPeople(held.size() - leaving, leaving, now.stream().filter(s -> s.ended() != null).count(),
                now.stream().filter(s -> s.price() == null).count());
        // a project whose people have no PO at all still has its row
        Map<Long, Project> onlyHeld = new LinkedHashMap<>();
        held.stream().map(WaitingForPoService.Stay::project).filter(p -> p != null && !byProject.containsKey(p.getId())).forEach(p -> onlyHeld.putIfAbsent(p.getId(), p));
        List<ProjectRow> projectRows = java.util.stream.Stream.concat(onlyHeld.values().stream()
                .map(p -> new ProjectRow(p.getId(), p.getName(), Objects.toString(p.getClientName(), ""), 0, sum(List.of()), heldByProject.get(p.getId()))),
                byProject.entrySet().stream().map(en -> new ProjectRow(en.getKey(), en.getValue().get(0).projectName(), clients.get(en.getKey()),
                        en.getValue().size(), sum(en.getValue().stream().map(PoRow::metrics).toList()), heldByProject.getOrDefault(en.getKey(), 0L))))
                .sorted(Comparator.comparing(ProjectRow::projectName))
                .toList();

        int lineCount = poRows.stream().mapToInt(p -> p.lineItems().size()).sum();
        // open positions without a PO yet belong to no line, but are open vacancies all the same (as on Open Positions)
        long noPo = openWithoutPo(f);
        Metrics sumAll = sum(poRows.stream().map(PoRow::metrics).toList());
        sumAll = new Metrics(sumAll.totalValue(), sumAll.utilized(), sumAll.committed(), sumAll.remaining(), sumAll.remainingAfterPlan(), sumAll.utilizationPct(),
                sumAll.activeEmployees(), sumAll.resigningEmployees(), sumAll.openVacancies() + noPo);
        Totals totals = new Totals(projectRows.size(), poRows.size(), lineCount, sumAll, noPo, waitingPeople);
        // the PO and Projects pages reuse this data, so a part is left out only for someone who may see it nowhere
        boolean seesProjects = whole || com.poms.security.Access.can(Permission.SEE_DASH_PROJECTS) || com.poms.security.Access.can(Permission.SEE_PROJECTS);
        boolean seesPos = whole || com.poms.security.Access.can(Permission.SEE_DASH_POS) || com.poms.security.Access.can(Permission.SEE_POS)
                || com.poms.security.Access.can(Permission.SEE_PROJECTS);
        return new DashboardResponse(today, !f.isEmpty(), totals, seesProjects ? projectRows : List.of(), seesPos ? poRows : List.of(),
                // the revenue panel is on the Dashboard only (its summary); the PO and Projects pages reuse the rest of this data
                withRevenue && !whole && com.poms.security.Access.can(Permission.SEE_DASHBOARD) && com.poms.security.Access.can(Permission.SEE_DASH_SUMMARY)
                        ? revenue(f, poRows, today) : null,
                facets(f, byLine, openByLine));
    }


    /** A line is over its limit once what it has billed up to the system date is more than its budget (remaining below 0). */
    static boolean overLimit(LineRow l) { return l.metrics().remaining().signum() < 0; }

    /** A line billed past its budget, for the bell and the PO's own panel. */
    public record OverLimitLine(Long poId, String poNumber, String projectName, String spocName, Long lineItemId, String lineNumber,
                                String description, String currency, BigDecimal budget, BigDecimal utilized, BigDecimal over,
                                List<String> people) {}

    /** Lines over their limit on POs that are not closed (a closed PO's remaining counts as 0), most over first. */
    @Transactional(readOnly = true)
    public List<OverLimitLine> overLimitLines(Long poId) {
        DashboardResponse d = build(new DashboardFilter(null, null, null, null, null, null, null, null, null), false);
        List<OverLimitLine> out = new ArrayList<>();
        for (PoRow po : d.purchaseOrders()) {
            if (poId != null && !poId.equals(po.poId())) continue;
            for (LineRow l : po.lineItems()) {
                if (!overLimit(l)) continue;
                out.add(new OverLimitLine(po.poId(), po.poNumber(), po.projectName(), po.spocName(), l.lineItemId(), l.lineNumber(),
                        l.description(), po.currency(), l.metrics().totalValue(), l.metrics().utilized(), l.metrics().remaining().negate(),
                        l.employees().stream().map(e -> e.employeeId() + " " + e.fullName()).toList()));
            }
        }
        out.sort(Comparator.comparing(OverLimitLine::over, Comparator.reverseOrder()));
        return out;
    }
    // ------------------------------------------------------------------ filter drop-downs

    /** Each drop-down lists what the lines matching every other filter have (its own selection is left out). */
    private Facets facets(DashboardFilter f, Map<Long, List<PoAssignment>> byLine, Map<Long, List<VacantPosition>> openByLine) {
        DashboardFilter noPo = new DashboardFilter(f.q(), null, f.project(), f.lineItem(), f.employeeId(), f.status(), f.month(), f.spoc(), f.client());
        DashboardFilter noProject = new DashboardFilter(f.q(), f.poNumber(), null, f.lineItem(), f.employeeId(), f.status(), f.month(), f.spoc(), f.client());
        DashboardFilter noSpoc = new DashboardFilter(f.q(), f.poNumber(), f.project(), f.lineItem(), f.employeeId(), f.status(), f.month(), null, f.client());
        DashboardFilter noClient = new DashboardFilter(f.q(), f.poNumber(), f.project(), f.lineItem(), f.employeeId(), f.status(), f.month(), f.spoc(), null);
        DashboardFilter noStatus = new DashboardFilter(f.q(), f.poNumber(), f.project(), f.lineItem(), f.employeeId(), null, f.month(), f.spoc(), f.client());
        Map<String, Set<Long>> poNumbers = new TreeMap<>(String.CASE_INSENSITIVE_ORDER), projectNames = new TreeMap<>(String.CASE_INSENSITIVE_ORDER),
                spocs = new TreeMap<>(String.CASE_INSENSITIVE_ORDER), statuses = new LinkedHashMap<>(),
                clients = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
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
                if (matches(noClient, po, li, as, vs)) {
                    // a client sees the POs of its projects, and the POs its projects' people or vacancies are on
                    clients.computeIfAbsent(clientLabel(po.getProject()), k -> new HashSet<>()).add(po.getId());
                    as.stream().map(PoAssignment::getProject).filter(Objects::nonNull)
                            .forEach(p -> clients.computeIfAbsent(clientLabel(p), k -> new HashSet<>()).add(po.getId()));
                    vs.stream().map(VacantPosition::getProject).filter(Objects::nonNull)
                            .forEach(p -> clients.computeIfAbsent(clientLabel(p), k -> new HashSet<>()).add(po.getId()));
                }
                if (matches(noStatus, po, li, as, vs))
                    for (String s : statuses.keySet()) if (statusMatch(s, as, vs)) statuses.get(s).add(po.getId());
            }
        }
        statuses.values().removeIf(Set::isEmpty);
        // "none" (projects without a client) last
        Set<Long> noClientPos = clients.remove("none");
        List<FacetValue> clientList = new ArrayList<>(facetList(clients));
        if (noClientPos != null) clientList.add(new FacetValue("none", noClientPos.size()));
        return new Facets(facetList(poNumbers), facetList(projectNames), facetList(spocs), facetList(statuses), clientList);
    }

    private static List<FacetValue> facetList(Map<String, Set<Long>> m) {
        return m.entrySet().stream().map(e -> new FacetValue(e.getKey(), e.getValue().size())).toList();
    }

    // ------------------------------------------------------------------ per line item

    private LineRow lineRow(PurchaseOrder po, PoLineItem li, List<PoAssignment> as, List<PoAssignment> guests, List<VacantPosition> vs,
                            Map<Long, PurchaseOrderService.SlotUsage> usage, LocalDate today, CostSplitService.Plan plan,
                            List<PoLineCharge> charges, List<EmployeeReward> lineRewards) {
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
            LocalDate end = a.billableUntil();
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
        // rewards: consumed once their billing month has started, planned before that
        for (EmployeeReward r : lineRewards) {
            if (YearMonth.of(r.getBillingYear(), r.getBillingMonth()).isAfter(YearMonth.from(today))) forecast = forecast.add(r.getAmount());
            else utilized = utilized.add(r.getAmount());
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
        // open vacancies: positions waiting to be filled (on hold ones are paused, so not counted)
        long open = vs.stream().filter(v -> v.getStatus() == VacancyStatus.OPEN).count();
        Metrics m = metrics(li.getAllocatedAmount(), utilized, committed, active, resigning, open, po.getStatus() == PoStatus.CLOSED);
        return new LineRow(li.getId(), li.getLineNumber(), li.getDescription(), li.getMonthlyRate(), li.getHeadcount(),
                PurchaseOrderService.available(li, usage), m, chips, vacancyChips, users, PurchaseOrderService.budgetIfSeen(li.getPositionBudget()));
    }

    // ------------------------------------------------------------------ filtering

    private long openWithoutPo(DashboardFilter f) { return openPositionsWithoutPo(f).size(); }

    /** Open positions that have no PO yet, within the filters that can apply to them (project, client, status, search). */
    List<VacantPosition> openPositionsWithoutPo(DashboardFilter f) {
        // a PO, SPOC, line or employee filter picks PO lines: these positions are on none
        if (has(f.spoc()) || has(f.poNumber()) || has(f.lineItem()) || has(f.employeeId())) return List.of();
        if (has(f.status()) && tokens(f.status()).stream().map(t -> t.toUpperCase(Locale.ROOT)).noneMatch(t -> t.equals("VACANT") || t.equals("VACANCY") || t.equals("OPEN"))) return List.of();
        return vacancies.findAllWithDetails().stream()
                .filter(v -> v.getStatus() == VacancyStatus.OPEN && !v.hasPo())
                .filter(v -> {
                    Project p = v.effectiveProject();
                    if (has(f.project()) && (p == null || !projectMatch(p, f.project()))) return false;
                    if (has(f.client()) && (p == null || tokens(f.client()).stream().noneMatch(t -> clientIs(p, t)))) return false;
                    return !has(f.q()) || like(v.getRole(), f.q()) || (p != null && (like(p.getName(), f.q()) || like(p.getClientName(), f.q())));
                }).toList();
    }

    private static boolean matches(DashboardFilter f, PurchaseOrder po, PoLineItem li, List<PoAssignment> as, List<VacantPosition> vs) {
        List<BooleanSupplier> checks = new ArrayList<>();
        // SPOC: any of the comma-separated names; "none" = POs without a SPOC
        if (has(f.spoc())) checks.add(() -> tokens(f.spoc()).stream().anyMatch(t -> t.equalsIgnoreCase("none")
                ? po.getSpocName() == null : t.equalsIgnoreCase(Objects.requireNonNullElse(po.getSpocName(), ""))));
        if (has(f.poNumber())) checks.add(() -> tokens(f.poNumber()).stream().anyMatch(t -> like(po.getPoNumber(), t)));
        // client: any of the comma-separated names ("none" = projects without a client); a shared PO counts for the client
        // of every project its people or vacancies belong to
        if (has(f.client())) checks.add(() -> tokens(f.client()).stream().anyMatch(t -> clientIs(po.getProject(), t)
                || as.stream().anyMatch(a -> a.getProject() != null && clientIs(a.getProject(), t))
                || vs.stream().anyMatch(v -> v.getProject() != null && clientIs(v.getProject(), t))));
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

    /** The client name a project is filed under ("none" when it has none). */
    private static String clientLabel(Project p) {
        String c = p.getClientName();
        return c == null || c.isBlank() ? "none" : c.trim().replaceAll("\\s+", " ");
    }

    private static java.util.function.Predicate<String> clientMatcher(Project p) { return t -> clientIs(p, t); }

    /** One client token: "none" matches projects without a client; otherwise the name, ignoring case and extra spaces. */
    private static boolean clientIs(Project p, String token) {
        return clientLabel(p).equalsIgnoreCase(token.trim().replaceAll("\\s+", " "));
    }

    /**
     * Revenue for the year so far: January to the current (system) month, one invoice preview per month on the lines the
     * dashboard shows for these filters, so the months add up to what the month card shows for each of them.
     */
    @Transactional(readOnly = true)
    public YearRevenue yearRevenue(DashboardFilter f) {
        LocalDate today = clock.today();
        YearMonth now = YearMonth.from(today);
        DashboardResponse d = forTotals(f);
        List<WaitingForPoService.Stay> stays = stays(f, d.purchaseOrders());
        List<YearMonthRevenue> months = new ArrayList<>();
        Map<String, BigDecimal> totals = new TreeMap<>();
        for (YearMonth ym = YearMonth.of(now.getYear(), 1); !ym.isAfter(now); ym = ym.plusMonths(1)) {
            DashboardFilter mf = new DashboardFilter(f.q(), f.poNumber(), f.project(), f.lineItem(), f.employeeId(), f.status(),
                    ym.toString(), f.spoc(), f.client());
            Map<String, BigDecimal> amounts = new TreeMap<>();
            for (var l : worked(mf, d.purchaseOrders(), today, stays))
                amounts.merge(Objects.requireNonNullElse(l.currency(), ""), l.amount(), BigDecimal::add);
            amounts.forEach((c, a) -> totals.merge(c, a, BigDecimal::add));
            months.add(new YearMonthRevenue(ym.toString(), amounts));
        }
        LocalDate jan1 = LocalDate.of(now.getYear(), 1, 1), dec31 = LocalDate.of(now.getYear(), 12, 31);
        int pos = (int) d.purchaseOrders().stream()
                .filter(p -> (p.startDate() == null || !p.startDate().isAfter(dec31)) && (p.endDate() == null || !p.endDate().isBefore(jan1)))
                .count();
        Set<Long> projectIds = d.purchaseOrders().stream().map(PoRow::projectId).collect(Collectors.toSet());
        List<String> clients = d.projects().stream().filter(p -> projectIds.contains(p.projectId()))
                .map(p -> p.clientName() == null || p.clientName().isBlank() ? null : p.clientName().trim())
                .filter(Objects::nonNull).distinct().sorted(String.CASE_INSENSITIVE_ORDER).toList();
        return new YearRevenue(now.getYear(), now.toString(), totals, months, pos, clients);
    }

    /**
     * The dashboard month's revenue after salaries, on the same lines and people as the revenue card: per person the
     * billed amount (unit price pro-rated by the invoice rules) minus their current salary pro-rated over the same days
     * (days they are billed, counted once even when a cost split bills them on several lines). Needs "Net revenue & margin"; each person only
     * with "Net revenue per person".
     */
    @Transactional(readOnly = true)
    public com.poms.web.dto.DashboardDtos.NetRevenue netRevenue(DashboardFilter f) {
        if (!com.poms.security.Access.can(Permission.SEE_NET_REVENUE))
            throw new com.poms.common.ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "Net revenue & margin is not ticked for you.", java.util.Map.of());
        LocalDate today = clock.today();
        YearMonth ym = revenueMonth(f, today);
        DashboardResponse d = forTotals(f);
        var lines = worked(f, d.purchaseOrders(), today, stays(f, d.purchaseOrders()));
        NetPart part = netPart(lines, ym, peopleOn(lines));
        // each person's unit price, salary and margin only for those it is ticked for
        List<com.poms.web.dto.DashboardDtos.NetPerson> shown = com.poms.security.Access.can(Permission.SEE_NET_REVENUE_PEOPLE) ? part.people() : List.of();
        return new com.poms.web.dto.DashboardDtos.NetRevenue(ym.getYear(), ym.getMonthValue(), part.totals(), shown, part.withoutSalary(), periodMargin(f, d.purchaseOrders(), today));
    }

    private record NetPart(List<com.poms.web.dto.DashboardDtos.NetPerson> people, List<com.poms.web.dto.DashboardDtos.NetTotal> totals, int withoutSalary) {}

    /** The people on these lines by employee ID (upper case), read in one go; without those now at a client the user can't see. */
    private Map<String, Employee> peopleOn(List<com.poms.web.dto.InvoiceDtos.InvoiceLineDto> lines) {
        Set<String> ids = lines.stream().map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::employeeId).filter(Objects::nonNull).map(x -> x.toUpperCase(Locale.ROOT)).collect(Collectors.toSet());
        Map<String, Employee> out = new HashMap<>();
        if (!ids.isEmpty()) employees.findByEmployeeIds(ids).stream().filter(e -> visibility.seesEmployee(e.getId()))
                .forEach(e -> out.put(e.getEmployeeId().toUpperCase(Locale.ROOT), e));
        return out;
    }

    /** One month's billed lines after salaries, per person and per currency. known: from peopleOn. */
    private NetPart netPart(List<com.poms.web.dto.InvoiceDtos.InvoiceLineDto> lines, YearMonth ym, Map<String, Employee> known) {
        // group per person (the employee ID on the line), keeping the order people first appear in
        Map<String, List<com.poms.web.dto.InvoiceDtos.InvoiceLineDto>> byPerson = new java.util.LinkedHashMap<>();
        for (var l : lines) byPerson.computeIfAbsent(Objects.requireNonNullElse(l.employeeId(), "?"), k -> new ArrayList<>()).add(l);
        List<com.poms.web.dto.DashboardDtos.NetPerson> people = new ArrayList<>();
        int withoutSalary = 0;
        int monthDays = ym.lengthOfMonth();
        for (var en : byPerson.entrySet()) {
            var ls = en.getValue();
            var service = ls.stream().filter(l -> !l.reward()).toList();
            BigDecimal rewards = ls.stream().filter(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::reward)
                    .map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal billed = service.stream().map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
            // the days billed this month, each counted once
            Set<LocalDate> days = new HashSet<>();
            for (var l : service)
                if (l.periodFrom() != null && l.periodTo() != null)
                    for (LocalDate x = l.periodFrom(); !x.isAfter(l.periodTo()); x = x.plusDays(1)) days.add(x);
            var first = ls.get(0);
            Employee e = first.employeeId() == null ? null : known.get(first.employeeId().toUpperCase(Locale.ROOT));   // none when now at a client the user can't see: no salary
            BigDecimal salary = e == null ? null : e.getMonthlySalary();
            if (!service.isEmpty() && salary == null) withoutSalary++;
            BigDecimal salaryCost = salary == null || service.isEmpty() ? BigDecimal.ZERO
                    : salary.multiply(BigDecimal.valueOf(days.size())).divide(BigDecimal.valueOf(monthDays), 2, java.math.RoundingMode.HALF_UP);
            BigDecimal net = billed.subtract(salaryCost);
            boolean onPo = service.stream().anyMatch(l -> !WAITING.equals(l.kind()));
            // a month partly before the PO: the PO's price is the one shown
            BigDecimal unitPrice = service.stream().filter(l -> !onPo || !WAITING.equals(l.kind())).map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::monthlyRate).filter(Objects::nonNull)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            String pos = ls.stream().map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::poNumber).filter(Objects::nonNull).distinct().collect(Collectors.joining(", "));
            people.add(new com.poms.web.dto.DashboardDtos.NetPerson(first.employeeId(), first.employeeName(), first.projectName(), pos,
                    first.currency(), days.size(), monthDays, service.isEmpty() ? null : unitPrice.setScale(2, java.math.RoundingMode.HALF_UP),
                    billed.setScale(2, java.math.RoundingMode.HALF_UP), salary, salaryCost, net.setScale(2, java.math.RoundingMode.HALF_UP),
                    pct(net, billed), rewards.setScale(2, java.math.RoundingMode.HALF_UP),
                    service.stream().filter(l -> WAITING.equals(l.kind())).findFirst().map(l -> l.poNumber() == null ? WAITING : "PO_ENDED").orElse(null)));
        }
        people.sort(java.util.Comparator.comparing(com.poms.web.dto.DashboardDtos.NetPerson::net).reversed());
        Map<String, List<com.poms.web.dto.DashboardDtos.NetPerson>> byCur = people.stream()
                .collect(Collectors.groupingBy(p -> Objects.requireNonNullElse(p.currency(), ""), TreeMap::new, Collectors.toList()));
        List<com.poms.web.dto.DashboardDtos.NetTotal> totals = new ArrayList<>();
        byCur.forEach((cur, ps) -> {
            BigDecimal b = ps.stream().map(com.poms.web.dto.DashboardDtos.NetPerson::billed).reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal s = ps.stream().map(com.poms.web.dto.DashboardDtos.NetPerson::salaryCost).reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal r = ps.stream().map(com.poms.web.dto.DashboardDtos.NetPerson::rewards).reduce(BigDecimal.ZERO, BigDecimal::add);
            totals.add(new com.poms.web.dto.DashboardDtos.NetTotal(cur, b, s, b.subtract(s), pct(b.subtract(s), b), r,
                    (int) ps.stream().filter(p -> p.unitPrice() != null).count()));
        });
        return new NetPart(people, totals, withoutSalary);
    }

    /**
     * Every month of a year for the revenue card: billed, one-time rewards and (with "Net revenue & margin") salaries, by the
     * same rules as the month and net revenue figures. Months after the current one are what is planned with today's people.
     */
    @Transactional(readOnly = true)
    public List<MoneyMonth> moneyYear(DashboardFilter f, int year) {
        LocalDate today = clock.today();
        YearMonth now = YearMonth.from(today);
        boolean net = com.poms.security.Access.can(Permission.SEE_NET_REVENUE);
        List<PoRow> rows = forTotals(f).purchaseOrders();
        List<WaitingForPoService.Stay> stays = stays(f, rows);
        Map<YearMonth, List<com.poms.web.dto.InvoiceDtos.InvoiceLineDto>> byMonth = new TreeMap<>();
        for (int m = 1; m <= 12; m++) {
            YearMonth ym = YearMonth.of(year, m);
            byMonth.put(ym, worked(new DashboardFilter(f.q(), f.poNumber(), f.project(), f.lineItem(), f.employeeId(), f.status(), ym.toString(), f.spoc(), f.client()), rows, today, stays));
        }
        Map<String, Employee> known = net ? peopleOn(byMonth.values().stream().flatMap(List::stream).toList()) : Map.of();
        List<MoneyMonth> out = new ArrayList<>();
        byMonth.forEach((ym, lines) -> {
            Map<String, BigDecimal> revenue = new TreeMap<>(), rewardSum = new TreeMap<>(), waiting = new TreeMap<>(), salaries = net ? new TreeMap<>() : null;
            for (var l : lines) {
                String cur = Objects.requireNonNullElse(l.currency(), "");
                revenue.merge(cur, l.amount(), BigDecimal::add);
                if (l.reward()) rewardSum.merge(cur, l.amount(), BigDecimal::add);
                if (WAITING.equals(l.kind())) waiting.merge(cur, l.amount(), BigDecimal::add);
            }
            int withoutSalary = 0;
            if (net) {
                NetPart part = netPart(lines, ym, known);
                part.totals().forEach(t -> salaries.put(t.currency(), t.salaries()));
                withoutSalary = part.withoutSalary();
            }
            out.add(new MoneyMonth(ym.toString(), ym.isAfter(now), revenue, rewardSum, salaries, lines.size(),
                    lines.stream().map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::employeeId).distinct().count(),
                    lines.stream().filter(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::proRated).count(), withoutSalary, waiting,
                    lines.stream().filter(l -> WAITING.equals(l.kind())).map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::employeeId).distinct().count()));
        });
        return out;
    }

    /** The whole-period margin of the POs shown (see PeriodMargin), people limited to the project / client filters like revenue. */
    private List<com.poms.web.dto.DashboardDtos.PeriodMargin> periodMargin(DashboardFilter f, List<PoRow> poRows, LocalDate today) {
        Set<Long> lineIds = new HashSet<>();
        poRows.forEach(po -> po.lineItems().forEach(li -> lineIds.add(li.lineItemId())));
        List<String> clientTokens = has(f.client()) ? tokens(f.client()) : List.of();
        final class Acc { BigDecimal bt = BigDecimal.ZERO, st = BigDecimal.ZERO, bp = BigDecimal.ZERO, sp = BigDecimal.ZERO;
            Set<Long> people = new HashSet<>(), noSalary = new HashSet<>(); LocalDate from, to; }
        Map<String, Acc> by = new TreeMap<>();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            if (!lineIds.contains(a.getLineItem().getId()) || a.getMonthlyRate() == null) continue;
            PurchaseOrder po = a.getLineItem().getPurchaseOrder();
            Project proj = a.getProject() != null ? a.getProject() : po.getProject();
            if (has(f.project()) && !projectMatch(proj, f.project())) continue;
            if (!clientTokens.isEmpty() && clientTokens.stream().noneMatch(t -> clientIs(proj, t))) continue;
            Employee e = a.getEmployee();
            LocalDate from = ProRata.billingStart(a.getStartDate(), po.getStartDate());
            LocalDate to = a.billableUntil();
            if (from == null || (to != null && to.isBefore(from))) continue;
            // someone now at a client the user can't see counts as having no salary entered: it is not theirs to know
            BigDecimal salary = visibility.seesEmployee(e.getId()) ? e.getMonthlySalary() : null;
            Acc acc = by.computeIfAbsent(Objects.requireNonNullElse(po.getCurrency(), ""), k -> new Acc());
            acc.people.add(e.getId());
            if (salary == null) acc.noSalary.add(e.getId());
            if (acc.from == null || from.isBefore(acc.from)) acc.from = from;
            if (po.getEndDate() != null && (acc.to == null || po.getEndDate().isAfter(acc.to))) acc.to = po.getEndDate();
            LocalDate pastEnd = ProRata.minOpen(to, today);
            if (!from.isAfter(pastEnd)) {
                acc.bt = acc.bt.add(ProRata.amountBetween(a.getMonthlyRate(), from, pastEnd));
                if (salary != null) acc.st = acc.st.add(ProRata.amountBetween(salary, from, pastEnd));
            }
            if (a.isActive() && to != null && to.isAfter(today)) {
                LocalDate s = ProRata.max(from, today.plusDays(1));
                acc.bp = acc.bp.add(ProRata.amountBetween(a.getMonthlyRate(), s, to));
                if (salary != null) acc.sp = acc.sp.add(ProRata.amountBetween(salary, s, to));
            }
        }
        List<com.poms.web.dto.DashboardDtos.PeriodMargin> out = new ArrayList<>();
        by.forEach((cur, x) -> {
            BigDecimal mt = x.bt.subtract(x.st), billedAll = x.bt.add(x.bp), mAll = mt.add(x.bp.subtract(x.sp));
            out.add(new com.poms.web.dto.DashboardDtos.PeriodMargin(cur, money2(x.bt), money2(x.st), money2(mt), pct(mt, x.bt),
                    money2(x.bp), money2(x.sp), money2(mAll), pct(mAll, billedAll), x.people.size(), x.noSalary.size(), x.from, x.to));
        });
        return out;
    }

    private static BigDecimal money2(BigDecimal v) { return v.setScale(2, RoundingMode.HALF_UP); }

    private static Double pct(BigDecimal part, BigDecimal whole) {
        return whole == null || whole.signum() == 0 ? null
                : part.multiply(BigDecimal.valueOf(100)).divide(whole, 1, java.math.RoundingMode.HALF_UP).doubleValue();
    }

    /** Month revenue on exactly the lines the dashboard shows (same pro-rata rules as the invoice). */
    private Revenue revenue(DashboardFilter f, List<PoRow> poRows, LocalDate today) {
        YearMonth ym = revenueMonth(f, today);
        var lines = worked(f, poRows, today, stays(f, poRows));
        BigDecimal amount = lines.stream().map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        Set<String> curs = lines.stream().map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::currency).filter(Objects::nonNull).collect(Collectors.toSet());
        return new Revenue(ym.getYear(), ym.getMonthValue(), amount, curs.size() == 1 ? curs.iterator().next() : (curs.isEmpty() ? null : "MIXED"),
                lines.size(), lines.stream().map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::employeeId).distinct().count(),
                lines.stream().filter(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::proRated).count(),
                lines.stream().filter(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::reward).count(),
                lines.stream().filter(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::reward).map(com.poms.web.dto.InvoiceDtos.InvoiceLineDto::amount).reduce(BigDecimal.ZERO, BigDecimal::add));
    }

    private static YearMonth revenueMonth(DashboardFilter f, LocalDate today) {
        try { return has(f.month()) ? YearMonth.parse(f.month().trim()) : YearMonth.from(today); }
        catch (Exception e) { return YearMonth.from(today); }
    }

    /** The kind of a line that is on no running PO: worked and counted, never invoiced as it is. */
    private static final String WAITING = "WAITING";

    /** What was worked in the filter's month: the invoice lines, and the people without a running PO at the price set for them. */
    private List<com.poms.web.dto.InvoiceDtos.InvoiceLineDto> worked(DashboardFilter f, List<PoRow> poRows, LocalDate today, List<WaitingForPoService.Stay> stays) {
        YearMonth ym = revenueMonth(f, today);
        List<com.poms.web.dto.InvoiceDtos.InvoiceLineDto> out = new ArrayList<>(revenueLines(f, poRows, today));
        for (WaitingForPoService.Stay s : stays) {
            var w = s.price() == null ? null : WaitingForPoService.line(s, ym);
            if (w == null || w.activeDays() == 0) continue;
            out.add(new com.poms.web.dto.InvoiceDtos.InvoiceLineDto(w.poNumber(), w.projectName(), null, null, w.employeeId(), w.employeeName(), w.periodFrom(), w.periodTo(),
                    w.activeDays(), w.totalDays(), w.monthlyRate(), w.amount(), w.activeDays() < w.totalDays(), null, w.currency(), WAITING, null));
        }
        return out;
    }

    /** Everyone without a running PO, now or before, that these filters leave. */
    private List<WaitingForPoService.Stay> stays(DashboardFilter f, List<PoRow> poRows) {
        Set<Long> lineIds = new HashSet<>();
        poRows.forEach(po -> po.lineItems().forEach(li -> lineIds.add(li.lineItemId())));
        return waitingForPo.stays().stream().filter(s -> {
            Project p = s.project();
            Employee e = s.employee();
            if (has(f.project()) && (p == null || !projectMatch(p, f.project()))) return false;
            if (has(f.client()) && (p == null || tokens(f.client()).stream().noneMatch(t -> clientIs(p, t)))) return false;
            // still on the line of a PO that ended: kept with that line
            if (s.ended() != null) return lineIds.contains(s.ended().getLineItem().getId());
            // a PO or line filter picks PO lines: they are on none
            if (has(f.poNumber()) || has(f.lineItem())) return false;
            String spoc = p == null || p.getSpocName() == null ? "" : p.getSpocName().trim();
            if (has(f.spoc()) && tokens(f.spoc()).stream().noneMatch(t -> t.equalsIgnoreCase("none") ? spoc.isEmpty() : t.equalsIgnoreCase(spoc))) return false;
            if (has(f.employeeId()) && !like(e.getEmployeeId(), f.employeeId())) return false;
            if (has(f.status()) && tokens(f.status()).stream().map(t -> t.toUpperCase(Locale.ROOT)).noneMatch(t -> t.equals("ACTIVE") ? e.getStatus() == EmployeeStatus.HIRED : t.equals(e.getStatus().name()))) return false;
            return !has(f.q()) || like(e.getEmployeeId(), f.q()) || like(e.getFullName(), f.q()) || like(spoc, f.q())
                    || (p != null && (like(p.getName(), f.q()) || like(p.getClientName(), f.q())));
        }).toList();
    }

    /** The invoice lines of the filter's month on the dashboard's lines (and, with a project or client filter, their people only). */
    private List<com.poms.web.dto.InvoiceDtos.InvoiceLineDto> revenueLines(DashboardFilter f, List<PoRow> poRows, LocalDate today) {
        YearMonth ym = revenueMonth(f, today);
        Set<String> keys = new HashSet<>();
        poRows.forEach(po -> po.lineItems().forEach(li -> keys.add(po.poNumber() + "#" + li.lineNumber())));
        // With a project filter, count only people of the matching projects (a shared PO also has other projects' people).
        Set<String> projectNames = new HashSet<>();
        if (has(f.project())) {
            orders.findAllWithDetails().forEach(po -> { if (projectMatch(po.getProject(), f.project())) projectNames.add(po.getProject().getName()); });
            assignments.findAllWithDetails().stream().map(PoAssignment::getProject).filter(Objects::nonNull)
                    .filter(p -> projectMatch(p, f.project())).forEach(p -> projectNames.add(p.getName()));
        }
        // Same for a client filter: only people of that client's projects
        Set<String> clientProjects = new HashSet<>();
        if (has(f.client())) {
            List<String> ts = tokens(f.client());
            orders.findAllWithDetails().forEach(po -> { if (ts.stream().anyMatch(t -> clientIs(po.getProject(), t))) clientProjects.add(po.getProject().getName()); });
            assignments.findAllWithDetails().stream().map(PoAssignment::getProject).filter(Objects::nonNull)
                    .filter(p -> ts.stream().anyMatch(t -> clientIs(p, t))).forEach(p -> clientProjects.add(p.getName()));
        }
        var preview = invoices.billable(new com.poms.web.dto.InvoiceDtos.InvoiceRequest(ym.getYear(), ym.getMonthValue(), null, null, null, null, null));
        return preview.lines().stream()
                .filter(l -> keys.contains(l.poNumber() + "#" + l.lineNumber()))
                .filter(l -> !has(f.project()) || projectNames.contains(l.projectName()))
                .filter(l -> !has(f.client()) || clientProjects.contains(l.projectName()))
                .toList();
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
