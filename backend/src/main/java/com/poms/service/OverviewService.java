package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.security.Access;
import com.poms.security.ClientVisibility;
import com.poms.web.dto.DashboardDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * The parts of the Dashboard beside its money totals, for the same filters: what needs attention (with snooze and assign),
 * the dates ahead, how long each PO's money lasts, what open positions could have billed, and the revenue target.
 */
@Service
public class OverviewService {

    /** Last working days and contract ends this close need attention. */
    static final int SOON_DAYS = 30;
    /** A line whose money runs out before its PO ends is worth a warning this many months ahead. */
    static final int EARLY_MONTHS = 6;
    private static final int MAX_UPCOMING = 100;
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("MMM d, yyyy", Locale.ENGLISH);

    private final DashboardService dashboard;
    private final ActionService actions;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final EmployeeRepository employees;
    private final PoLineChargeRepository lineCharges;
    private final CostSplitService costSplits;
    private final ClockService clock;
    private final RevenueTargetRepository targets;
    private final AlertSnoozeRepository snoozes;
    private final AlertAssignmentRepository given;
    private final AppUserRepository users;
    private final ClientVisibility visibility;
    private final AuditService audit;

    public OverviewService(DashboardService dashboard, ActionService actions, PoAssignmentRepository assignments, VacantPositionRepository vacancies,
                           EmployeeRepository employees, PoLineChargeRepository lineCharges, CostSplitService costSplits, ClockService clock,
                           RevenueTargetRepository targets, AlertSnoozeRepository snoozes, AlertAssignmentRepository given,
                           AppUserRepository users, ClientVisibility visibility, AuditService audit) {
        this.dashboard = dashboard; this.actions = actions; this.assignments = assignments; this.vacancies = vacancies;
        this.employees = employees; this.lineCharges = lineCharges; this.costSplits = costSplits; this.clock = clock;
        this.targets = targets; this.snoozes = snoozes; this.given = given; this.users = users; this.visibility = visibility; this.audit = audit;
    }

    private static void needSummary() {
        if (!Access.can(Permission.SEE_DASHBOARD) || !Access.can(Permission.SEE_DASH_SUMMARY))
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "The Dashboard's summary is not ticked for you.", Map.of());
    }

    // ------------------------------------------------------------------ revenue card and target

    @Transactional(readOnly = true)
    public MoneyYear money(DashboardFilter f, Integer year) {
        needSummary();
        LocalDate today = clock.today();
        int y = year == null ? today.getYear() : year;
        if (y < 2000 || y > today.getYear() + 10) throw ApiException.rule("Choose a year between 2000 and " + (today.getYear() + 10) + ".");
        // a target is for the whole company: shown only next to the whole company's figures
        boolean whole = f.isEmpty() && visibility.seesEverything();
        Map<String, BigDecimal> t = whole ? new TreeMap<>(targets.findByYear(y).stream()
                .collect(Collectors.toMap(RevenueTarget::getCurrency, RevenueTarget::getMonthlyAmount))) : null;
        return new MoneyYear(y, today, dashboard.moneyYear(f, y), t, whole && Access.can(Permission.REVENUE_TARGET));
    }

    /** monthly null or 0 takes the target off. */
    @Transactional
    public void setTarget(int year, String currency, BigDecimal monthly) {
        needSummary();
        if (year < 2000 || year > 2100) throw ApiException.rule("Choose a valid year.");
        if (!visibility.seesEverything()) throw ApiException.rule("The target covers every client, and some are hidden from you.");
        String cur = currency == null ? "" : currency.trim().toUpperCase(Locale.ROOT);
        if (!cur.matches("[A-Z]{3}")) throw ApiException.rule("Choose a currency.");
        if (monthly != null && (monthly.signum() < 0 || monthly.compareTo(new BigDecimal("1000000000000")) > 0)) throw ApiException.rule("Enter a valid amount.");
        Optional<RevenueTarget> old = targets.findByYearAndCurrency(year, cur);
        if (monthly == null || monthly.signum() == 0) {
            old.ifPresent(t -> { targets.delete(t); audit.record("REVENUE_TARGET_REMOVED", "Settings", year + " " + cur, "Monthly revenue target removed"); });
            return;
        }
        RevenueTarget t = old.orElseGet(() -> new RevenueTarget(year, cur));
        t.setMonthlyAmount(monthly.setScale(2, RoundingMode.HALF_UP));
        targets.save(t);
        audit.record("REVENUE_TARGET_SET", "Settings", year + " " + cur, "Monthly revenue target " + t.getMonthlyAmount().toPlainString() + " " + cur);
    }

    // ------------------------------------------------------------------ overview

    @Transactional(readOnly = true)
    public Overview overview(DashboardFilter f) {
        needSummary();
        return build(f);
    }

    private Overview build(DashboardFilter f) {
        LocalDate today = clock.today();
        List<PoRow> rows = dashboard.forTotals(f).purchaseOrders();
        List<RunOut> runOuts = runOuts(rows, today);
        Map<Long, VacantPosition> open = openPositions(f, rows);
        return new Overview(today, seats(open.values(), today), runOuts, upcoming(f, rows, today), alerts(f, rows, runOuts, open.values(), today));
    }

    /** The open positions the Dashboard counts: on the filtered lines, plus those still without a PO. */
    private Map<Long, VacantPosition> openPositions(DashboardFilter f, List<PoRow> rows) {
        Set<Long> ids = new HashSet<>();
        rows.forEach(p -> p.lineItems().forEach(l -> l.vacancies().stream().filter(v -> !v.onHold()).forEach(v -> ids.add(v.id()))));
        Map<Long, VacantPosition> out = new LinkedHashMap<>();
        vacancies.findAllWithDetails().stream().filter(v -> ids.contains(v.getId())).forEach(v -> out.put(v.getId(), v));
        dashboard.openPositionsWithoutPo(f).forEach(v -> out.put(v.getId(), v));
        return out;
    }

    /** Longest empty first. Empty since the day the position could start (never before its PO), else the day it was opened. */
    private static List<Seat> seats(Collection<VacantPosition> open, LocalDate today) {
        boolean prices = Access.seesUnitPrice();
        List<Seat> out = new ArrayList<>();
        for (VacantPosition v : open) {
            PoLineItem li = v.getLineItem();
            PurchaseOrder po = li == null ? null : li.getPurchaseOrder();
            LocalDate since = emptySince(v);
            boolean started = since != null && !since.isAfter(today);
            BigDecimal rate = v.getMonthlyRate();
            // nothing can be billed after the PO ends, or on a closed one
            LocalDate until = po == null ? today : ProRata.minOpen(today, po.getEndDate());
            BigDecimal missed = rate == null || !started || (po != null && po.getStatus() == PoStatus.CLOSED) ? BigDecimal.ZERO : ProRata.amountBetween(rate, since, until);
            Project p = v.effectiveProject();
            out.add(new Seat(v.getId(), v.getRole(), p == null ? null : p.getName(), po == null ? null : po.getPoNumber(), li == null ? null : li.getLineNumber(),
                    since, started ? ChronoUnit.DAYS.between(since, today) + 1 : 0, prices ? rate : null, po == null ? null : po.getCurrency(),
                    prices && rate != null ? missed : null));
        }
        out.sort(Comparator.comparingLong(Seat::days).reversed().thenComparing(Seat::vacancyId));
        return out;
    }

    /** Null while the leaver's last working day isn't known: they are still there. */
    private static LocalDate emptySince(VacantPosition v) {
        if (v.waitsForLeaverDate()) return null;
        LocalDate since = v.getAvailableFrom() != null ? v.getAvailableFrom() : v.getCreatedAt().atZone(ZoneId.systemDefault()).toLocalDate();
        return v.hasPo() ? ProRata.max(since, v.getLineItem().getPurchaseOrder().getStartDate()) : since;
    }

    /** Money left on each open PO against what it is billed per month today; the PO that runs dry first comes first. */
    private List<RunOut> runOuts(List<PoRow> rows, LocalDate today) {
        CostSplitService.Plan plan = costSplits.plan();
        Map<Long, BigDecimal> spend = new HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            if (!a.isActive() || a.getMonthlyRate() == null) continue;
            LocalDate from = ProRata.billingStart(a.getStartDate(), a.getLineItem().getPurchaseOrder().getStartDate()), to = a.billableUntil();
            if (from == null || from.isAfter(today) || (to != null && to.isBefore(today))) continue;
            for (CostSplitService.Charge c : plan.today(a, today)) spend.merge(c.line().getId(), c.rate(), BigDecimal::add);
        }
        for (PoLineCharge c : lineCharges.findAllWithDetails())
            if (!c.getStartDate().isAfter(today) && (c.getEndDate() == null || !c.getEndDate().isBefore(today)))
                spend.merge(c.getLineItem().getId(), c.getMonthlyAmount(), BigDecimal::add);
        List<RunOut> out = new ArrayList<>();
        for (PoRow p : rows) {
            if (p.status().equals("CLOSED") || p.endDate() == null || p.endDate().isBefore(today)) continue;
            BigDecimal monthly = BigDecimal.ZERO;
            LineRow first = null;
            LocalDate firstDate = null;
            for (LineRow l : p.lineItems()) {
                BigDecimal s = spend.getOrDefault(l.lineItemId(), BigDecimal.ZERO);
                monthly = monthly.add(s);
                LocalDate d = lasts(l.metrics().remaining(), s, today);
                if (d != null && (firstDate == null || d.isBefore(firstDate))) { first = l; firstDate = d; }
            }
            LocalDate until = lasts(p.metrics().remaining(), monthly, today);
            out.add(new RunOut(p.poId(), p.poNumber(), p.projectName(), p.currency(), p.metrics().remaining(), monthly.setScale(2, RoundingMode.HALF_UP),
                    until, p.endDate(), until != null && until.isBefore(p.endDate()), first == null ? null : first.lineItemId(),
                    first == null ? null : first.lineNumber(), firstDate));
        }
        out.sort(Comparator.comparing(RunOut::lastsUntil, Comparator.nullsLast(Comparator.naturalOrder())).thenComparing(RunOut::poNumber));
        return out;
    }

    /** The day the money is used up at this monthly amount; null when nothing is billed (or it lasts beyond 50 years). */
    static LocalDate lasts(BigDecimal left, BigDecimal monthly, LocalDate today) {
        if (monthly == null || monthly.signum() <= 0) return null;
        if (left.signum() <= 0) return today;
        BigDecimal[] q = left.divideAndRemainder(monthly);
        if (q[0].compareTo(BigDecimal.valueOf(600)) > 0) return null;
        LocalDate d = today.plusMonths(q[0].longValue());
        return d.plusDays(q[1].multiply(BigDecimal.valueOf(d.lengthOfMonth())).divide(monthly, 0, RoundingMode.DOWN).longValue());
    }

    /** The people the filters leave: on the filtered lines, or everyone who still works here when nothing is filtered. */
    private List<Employee> people(DashboardFilter f, List<PoRow> rows) {
        Set<Long> ids = new HashSet<>();
        rows.forEach(p -> p.lineItems().forEach(l -> l.employees().forEach(e -> ids.add(e.id()))));
        return employees.findAll().stream().filter(e -> e.getStatus() != EmployeeStatus.RESIGNED && (f.isEmpty() || ids.contains(e.getId())))
                .sorted(Comparator.comparing(Employee::getFullName, String.CASE_INSENSITIVE_ORDER)).toList();
    }

    private List<Upcoming> upcoming(DashboardFilter f, List<PoRow> rows, LocalDate today) {
        List<Upcoming> out = new ArrayList<>();
        if (Access.can(Permission.SEE_POS) || Access.can(Permission.SEE_DASH_POS))
            for (PoRow p : rows)
                if (!p.status().equals("CLOSED") && p.endDate() != null && !p.endDate().isBefore(today))
                    out.add(new Upcoming("PO_END:" + p.poId(), "PO_END", p.endDate(), p.poNumber() + " ends", p.projectName(), poLink(p.poNumber())));
        if (Access.can(Permission.SEE_EMPLOYEES))
            for (Employee e : people(f, rows)) {
                String link = "/employees/" + e.getId();
                if (e.getLastWorkingDay() != null && !e.getLastWorkingDay().isBefore(today))
                    out.add(new Upcoming("LEAVING:" + e.getId(), "LEAVING", e.getLastWorkingDay(), e.getFullName() + "'s last working day", e.getRole(), link));
                else if (e.getContractEndDate() != null && !e.getContractEndDate().isBefore(today))
                    out.add(new Upcoming("CONTRACT_END:" + e.getId(), "CONTRACT_END", e.getContractEndDate(), e.getFullName() + "'s contract ends", e.getRole(), link));
                if (!e.isHireDatePending() && e.getHireDate() != null && e.getHireDate().isAfter(today))
                    out.add(new Upcoming("JOINING:" + e.getId(), "JOINING", e.getHireDate(), e.getFullName() + " joins", e.getRole(), link));
            }
        out.sort(Comparator.comparing(Upcoming::date).thenComparing(Upcoming::title));
        return out.size() > MAX_UPCOMING ? new ArrayList<>(out.subList(0, MAX_UPCOMING)) : out;
    }

    private static String poLink(String poNumber) { return "/purchase-orders?po=" + java.net.URLEncoder.encode(poNumber, java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20"); }

    // ------------------------------------------------------------------ alerts

    /**
     * What needs attention now, urgent first. A kind that is also a bell notification follows that tick (Notifications);
     * someone given an alert sees it without the tick, as long as they may open the section it is about.
     */
    private List<Alert> alerts(DashboardFilter f, List<PoRow> rows, List<RunOut> runOuts, Collection<VacantPosition> open, LocalDate today) {
        String me = AuditService.currentUser();
        Map<String, AlertAssignment> assigned = given.findAll().stream().collect(Collectors.toMap(AlertAssignment::getAlertKey, a -> a));
        Map<String, LocalDate> snoozed = snoozes.findByUsername(me).stream().filter(s -> s.getUntil().isAfter(today))
                .collect(Collectors.toMap(AlertSnooze::getAlertKey, AlertSnooze::getUntil));
        Map<String, String> names = new HashMap<>();
        List<Alert> out = new ArrayList<>();
        class Add {
            /** tick: the notification it follows; null for one that only needs the Employees section. */
            void add(Permission tick, String key, String kind, String tone, String title, String detail, LocalDate date, String link, Long poId, Long person, Long vacancy) {
                AlertAssignment a = assigned.get(key);
                boolean mine = a != null && a.getAssignedTo().equals(me);
                boolean may = tick == null ? Access.can(Permission.SEE_EMPLOYEES)
                        : Access.notified(tick) || (mine && tick.visibleWith().stream().anyMatch(Access::can));
                if (!may) return;
                out.add(new Alert(key, kind, tone, title, detail, date, link, poId, person, vacancy, a == null ? null : name(a.getAssignedTo()), mine,
                        a == null ? null : name(a.getAssignedBy()), a != null && a.getAssignedBy().equals(me), a == null ? null : a.getNote(), snoozed.get(key)));
            }
            String name(String username) { return names.computeIfAbsent(username, u -> users.findByUsername(u).map(AppUser::getFullName).orElse(u)); }
        }
        Add to = new Add();
        ActionService.ActionSummary now = actions.everything();
        Set<Long> warned = new HashSet<>();
        for (var l : now.overLimit()) {
            warned.add(l.lineItemId());
            to.add(Permission.NOTIFY_LINE_OVER_LIMIT, "LINE_OVER:" + l.lineItemId(), "LINE_OVER", "bad", l.poNumber() + " line " + l.lineNumber() + " is over its budget",
                    l.description(), null, poLink(l.poNumber()), l.poId(), null, null);
        }
        for (var l : now.lines()) {
            if (!warned.add(l.lineItemId())) continue;
            boolean shortNow = l.reason().equals("LINE_CANT_COVER_NEXT_MONTH");
            to.add(Permission.NOTIFY_PO_LINES, (shortNow ? "LINE_SHORT:" : "LINE_LOW:") + l.lineItemId(), shortNow ? "LINE_SHORT" : "LINE_LOW", shortNow ? "bad" : "warn",
                    l.poNumber() + " line " + l.lineNumber() + (shortNow ? " can't cover next month" : " runs out the month after next"), l.description(), null, poLink(l.poNumber()), l.poId(), null, null);
        }
        for (RunOut r : runOuts)
            if (r.lineLastsUntil() != null && r.lineLastsUntil().isBefore(r.endDate()) && !r.lineLastsUntil().isAfter(today.plusMonths(EARLY_MONTHS)) && warned.add(r.lineItemId()))
                to.add(Permission.NOTIFY_PO_LINES, "LINE_EARLY:" + r.lineItemId(), "LINE_EARLY", "warn", r.poNumber() + " line " + r.lineNumber() + " runs out before the PO ends",
                        "At today's spending; the PO ends " + D.format(r.endDate()), r.lineLastsUntil(), poLink(r.poNumber()), r.poId(), null, null);
        // people and positions on POs that are over or ending: one alert per PO
        Map<Long, List<ActionService.ActionItem>> byPo = now.items().stream().collect(Collectors.groupingBy(ActionService.ActionItem::poId, LinkedHashMap::new, Collectors.toList()));
        byPo.forEach((poId, items) -> {
            var i = items.get(0);
            boolean soon = i.reason().equals("PO_ENDING_SOON");
            to.add(Permission.NOTIFY_PO_ENDING, (soon ? "PO_ENDING:" : "PO_OVER:") + poId, soon ? "PO_ENDING" : "PO_OVER", soon ? "warn" : "bad",
                    i.poNumber() + (soon ? " ends soon" : i.reason().equals("PO_CLOSED") ? " is closed" : " has ended"),
                    items.size() + (items.size() == 1 ? " person or position" : " people or positions") + " still on it", i.poEndDate(), poLink(i.poNumber()), poId, null, null);
        });
        for (var m : now.missingLwd())
            to.add(Permission.NOTIFY_MISSING_LWD, "MISSING_LWD:" + m.employeePk(), "MISSING_LWD", "bad", m.name() + " has no last working day", m.role(), null, "/employees/" + m.employeePk(), null, m.employeePk(), null);
        List<Employee> people = people(f, rows);
        for (Employee e : people)
            if (e.getLastWorkingDay() != null && !e.getLastWorkingDay().isBefore(today) && !e.getLastWorkingDay().isAfter(today.plusDays(SOON_DAYS)))
                to.add(null, "LEAVING:" + e.getId() + ":" + e.getLastWorkingDay(), "LEAVING", "warn", e.getFullName() + " is leaving", e.getRole(), e.getLastWorkingDay(), "/employees/" + e.getId(), null, e.getId(), null);
        for (Employee e : people) {
            LocalDate end = e.getContractEndDate();
            // someone leaving needs no renewal
            if (end == null || e.getLastWorkingDay() != null || end.isAfter(today.plusDays(SOON_DAYS))) continue;
            boolean late = end.isBefore(today);
            to.add(null, "CONTRACT:" + e.getId() + ":" + end, "CONTRACT", late ? "bad" : "warn", e.getFullName() + (late ? "'s contract has ended" : "'s contract ends soon"), e.getRole(), end, "/employees/" + e.getId(), null, e.getId(), null);
        }
        for (var n : now.noPo())
            to.add(Permission.NOTIFY_NO_PO, "NO_PO:" + n.vacancyId(), "NO_PO", "warn", n.role() + " is waiting for a PO",
                    (n.projectName() == null ? "" : n.projectName() + " · ") + "opened " + D.format(n.openedOn()), null, "/positions", null, null, n.vacancyId());
        for (VacantPosition v : open) {
            if (!v.hasPo()) continue;   // waiting for a PO: listed above
            to.add(null, "VACANCY:" + v.getId(), "VACANCY", "info", v.getRole(), v.getLineItem().getPurchaseOrder().getPoNumber() + " · " + v.effectiveProject().getName(),
                    emptySince(v), "/positions", v.getLineItem().getPurchaseOrder().getId(), null, v.getId());
        }
        for (var n : now.newIds())
            to.add(Permission.NOTIFY_TEMP_IDS, "NEW_ID:" + n.employeePk(), "NEW_ID", "info", n.name() + " needs an Employee ID", n.role(), null, "/employees/" + n.employeePk(), null, n.employeePk(), null);
        for (Employee e : people)
            if (e.getContractEndDate() == null && e.getLastWorkingDay() == null)
                to.add(null, "NO_CONTRACT:" + e.getId(), "NO_CONTRACT", "info", e.getFullName(), e.getRole(), null, "/employees/" + e.getId(), null, e.getId(), null);
        if (f.isEmpty()) return out;
        Set<Long> poIds = rows.stream().map(PoRow::poId).collect(Collectors.toSet()), personIds = people.stream().map(Employee::getId).collect(Collectors.toSet()),
                vacancyIds = open.stream().map(VacantPosition::getId).collect(Collectors.toSet());
        return out.stream().filter(a -> a.vacancyId() != null ? vacancyIds.contains(a.vacancyId()) : a.employeePk() != null ? personIds.contains(a.employeePk()) : poIds.contains(a.poId())).toList();
    }

    /** The alerts among these keys that the signed-in user has in front of them. */
    private List<Alert> mine(List<String> keys) {
        needSummary();
        Set<String> wanted = new HashSet<>(keys == null ? List.of() : keys);
        List<Alert> found = build(new DashboardFilter(null, null, null, null, null, null, null, null, null)).alerts().stream().filter(a -> wanted.contains(a.key())).toList();
        if (found.isEmpty()) throw ApiException.notFound("This alert is no longer there. Reload the page.");
        return found;
    }

    /** Put alerts away until a date, for the signed-in user only. */
    @Transactional
    public void snooze(List<String> keys, LocalDate until) {
        LocalDate today = clock.today();
        if (until == null || !until.isAfter(today) || until.isAfter(today.plusYears(1))) throw ApiException.rule("Choose a date after today, within a year.", Map.of("until", "Choose a date after today, within a year."));
        String me = AuditService.currentUser();
        List<Alert> alerts = mine(keys);
        Map<String, AlertSnooze> old = snoozes.findByUsername(me).stream().collect(Collectors.toMap(AlertSnooze::getAlertKey, s -> s));
        for (Alert a : alerts) {
            AlertSnooze s = old.getOrDefault(a.key(), new AlertSnooze(me, a.key()));
            s.setUntil(until);
            snoozes.save(s);
        }
    }

    @Transactional
    public void wake(List<String> keys) {
        Set<String> k = new HashSet<>(keys == null ? List.of() : keys);
        snoozes.deleteAll(snoozes.findByUsername(AuditService.currentUser()).stream().filter(s -> k.contains(s.getAlertKey())).toList());
    }

    public record Colleague(Long id, String fullName) {}

    /** Who an alert can be given to: active users who see the Dashboard's summary. */
    @Transactional(readOnly = true)
    public List<Colleague> colleagues() {
        needSummary();
        String me = AuditService.currentUser();
        return users.findAllByOrderByUsernameAsc().stream().filter(u -> u.isEnabled() && !u.getUsername().equals(me) && seesSummary(u))
                .map(u -> new Colleague(u.getId(), u.getFullName())).sorted(Comparator.comparing(Colleague::fullName, String.CASE_INSENSITIVE_ORDER)).toList();
    }

    private static boolean seesSummary(AppUser u) { return u.has(Permission.ADMIN) || (u.has(Permission.SEE_DASHBOARD) && u.has(Permission.SEE_DASH_SUMMARY)); }

    /** Give alerts to a colleague. Refused when one is about a client or a section they can't see, so nothing hidden reaches them. */
    @Transactional
    public void assign(List<String> keys, Long userId, String note) {
        AppUser to = userId == null ? null : users.findById(userId).filter(u -> u.isEnabled() && seesSummary(u)).orElse(null);
        if (to == null) throw ApiException.rule("Choose a colleague.", Map.of("userId", "Choose a colleague."));
        String me = AuditService.currentUser();
        List<Alert> alerts = mine(keys);
        if (!to.has(Permission.ADMIN)) for (Alert a : alerts) {
            boolean section = tickOf(a.kind()) == null ? to.has(Permission.SEE_EMPLOYEES) : tickOf(a.kind()).visibleWith().stream().anyMatch(to::has);
            if (!section || !visibility.userSees(to.getUsername(), a.poId(), a.employeePk(), a.vacancyId()))
                throw ApiException.rule(to.getFullName() + " can't see \"" + a.title() + "\". Choose someone else.");
        }
        Map<String, AlertAssignment> old = given.findAll().stream().collect(Collectors.toMap(AlertAssignment::getAlertKey, x -> x));
        for (Alert a : alerts) {
            AlertAssignment x = old.getOrDefault(a.key(), new AlertAssignment(a.key()));
            x.give(to.getUsername(), me, note == null || note.isBlank() ? null : note.trim(), cut(bellTitle(a), 300), cut(a.detail(), 500), a.link());
            given.save(x);
        }
        // back on their list even if they had put it away
        Set<String> given = alerts.stream().map(Alert::key).collect(Collectors.toSet());
        snoozes.deleteAll(snoozes.findByUsername(to.getUsername()).stream().filter(s -> given.contains(s.getAlertKey())).toList());
    }

    /** Some alerts are only a name on the Dashboard, where their group says what they are about. */
    private static String bellTitle(Alert a) {
        return switch (a.kind()) {
            case "VACANCY" -> "Open position: " + a.title();
            case "NO_CONTRACT" -> a.title() + " has no contract end date";
            default -> a.title();
        };
    }

    private static Permission tickOf(String kind) {
        return switch (kind) {
            case "LINE_OVER" -> Permission.NOTIFY_LINE_OVER_LIMIT;
            case "LINE_SHORT", "LINE_LOW", "LINE_EARLY" -> Permission.NOTIFY_PO_LINES;
            case "PO_ENDING", "PO_OVER" -> Permission.NOTIFY_PO_ENDING;
            case "MISSING_LWD" -> Permission.NOTIFY_MISSING_LWD;
            case "NO_PO" -> Permission.NOTIFY_NO_PO;
            case "NEW_ID" -> Permission.NOTIFY_TEMP_IDS;
            default -> null;
        };
    }

    private static String cut(String s, int n) { return s == null || s.length() <= n ? s : s.substring(0, n - 1) + "…"; }

    /** Done with it, or taking it back: the colleague it was given to, whoever gave it, or an administrator. */
    @Transactional
    public void release(List<String> keys) {
        Set<String> k = new HashSet<>(keys == null ? List.of() : keys);
        String me = AuditService.currentUser();
        given.deleteAll(given.findAll().stream().filter(a -> k.contains(a.getAlertKey())
                && (a.getAssignedTo().equals(me) || a.getAssignedBy().equals(me) || Access.can(Permission.ADMIN))).toList());
    }
}
