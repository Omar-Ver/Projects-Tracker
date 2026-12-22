package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.PoAssignmentRepository;
import com.poms.repository.ProjectRepository;
import com.poms.repository.PurchaseOrderRepository;
import com.poms.repository.VacantPositionRepository;
import com.poms.security.Access;
import com.poms.service.ReportService.Column;
import com.poms.service.ReportService.DatasetInfo;
import com.poms.service.ReportService.Highlight;
import com.poms.service.ReportService.Option;
import com.poms.service.ReportService.ReportRequest;
import com.poms.service.ReportService.ReportResult;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * The custom "Projects, POs &amp; people" report: projects, their POs (dates, duration), the POs' lines (headcount) and the
 * people on each line, down to the level asked for, with the columns asked for.
 * <ul>
 *   <li>"outline" layout: an organized tree - a project row, its PO rows, their line rows, their people - each parent row
 *       adding up what is under it;</li>
 *   <li>"table" layout: one row per item of the chosen level, the parents' details repeated on each row (for filtering in Excel).</li>
 * </ul>
 * People are counted as of the period end: hired &amp; working, waiting to join, resigning; "candidates assigned" is
 * working + waiting to join. Joined / left count the people who started / ended on a line during the period.
 */
@Service
public class ProjectReportService {

    static final String KEY = "projects";
    static final int PROJECT = 0, PO = 1, LINE = 2, PERSON = 3;
    private static final List<String> LEVELS = List.of("project", "po", "line", "person");
    /** In the outline layout these make up the first ("item") column instead of columns of their own. */
    private static final Set<String> IDENTITY = Set.of("project", "poNumber", "lineNumber", "description", "employeeId", "employeeName");
    private static final List<String> DEFAULTS = List.of("project", "poNumber", "poStatus", "startDate", "endDate", "months",
            "lineNumber", "description", "employeeId", "employeeName", "personStatus", "onLineFrom",
            "headcount", "assigned", "working", "noPo", "waiting", "openVacancies", "freeSlots");

    private final ProjectRepository projects;
    private final PurchaseOrderRepository orders;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final ClockService clock;
    private final WaitingForPoService waitingForPo;

    public ProjectReportService(ProjectRepository projects, PurchaseOrderRepository orders, PoAssignmentRepository assignments,
                                VacantPositionRepository vacancies, ClockService clock, WaitingForPoService waitingForPo) {
        this.waitingForPo = waitingForPo;
        this.projects = projects; this.orders = orders; this.assignments = assignments; this.vacancies = vacancies; this.clock = clock;
    }

    // ================================================================== columns

    private static Column col(String key, String label, String type, boolean total, String group, boolean inherit, Integer... levels) {
        return new Column(key, label, type, total, group, List.of(levels), inherit);
    }

    /** Every column the user may pick, in the order reports show them. */
    List<Column> columns() {
        String p = "Project & PO", l = "PO lines", h = "Headcount & people", m = "Money", e = "Person";
        List<Column> c = new ArrayList<>(List.of(
                col("project", "Project", "text", false, p, true, PROJECT),
                col("client", "Client", "text", false, p, true, PROJECT),
                col("poNumber", "PO number", "text", false, p, true, PO),
                col("poStatus", "PO status", "text", false, p, true, PO),
                col("spoc", "SPOC", "text", false, p, true, PO),
                col("startDate", "Start date", "date", false, p, true, PROJECT, PO),
                col("endDate", "End date", "date", false, p, true, PROJECT, PO),
                col("months", "Duration (months)", "int", false, p, true, PROJECT, PO),
                col("daysToEnd", "Days to end", "int", false, p, true, PROJECT, PO),
                col("currency", "Currency", "text", false, p, true, PROJECT, PO),
                col("pos", "POs", "int", true, p, false, PROJECT),
                col("lines", "Lines", "int", true, l, false, PROJECT, PO),
                col("lineNumber", "Line", "text", false, l, true, LINE),
                col("description", "Line description", "text", false, l, true, LINE),
                col("lineRate", "Line monthly rate", "money", false, l, true, LINE),   // removed below without "Unit prices"
                col("headcount", "Headcount (PO lines)", "num", true, h, false, PROJECT, PO, LINE),
                col("assigned", "Candidates assigned", "int", true, h, false, PROJECT, PO, LINE, PERSON),
                col("working", "Hired & working", "int", true, h, false, PROJECT, PO, LINE, PERSON),
                col("noPo", "Of them, no running PO", "int", true, h, false, PROJECT, PO, LINE, PERSON),
                col("waiting", "Waiting to join", "int", true, h, false, PROJECT, PO, LINE, PERSON),
                col("resigning", "Resigning", "int", true, h, false, PROJECT, PO, LINE, PERSON),
                col("openVacancies", "Open vacancies", "int", true, h, false, PROJECT, PO, LINE),
                col("freeSlots", "Free slots", "int", true, h, false, PROJECT, PO, LINE),
                col("fillPct", "Filled % (working ÷ headcount)", "pct", false, h, false, PROJECT, PO, LINE),
                col("joined", "Joined in period", "int", true, h, false, PROJECT, PO, LINE, PERSON),
                col("left", "Left in period", "int", true, h, false, PROJECT, PO, LINE, PERSON),
                col("names", "People on the line (names)", "text", false, h, false, LINE),
                col("value", "Value", "money", true, m, false, PROJECT, PO, LINE),
                col("runRate", "Monthly run rate (people now)", "money", true, m, false, PROJECT, PO, LINE, PERSON),
                col("employeeId", "HR code", "text", false, e, false, PERSON),
                col("employeeName", "Name", "text", false, e, false, PERSON),
                col("role", "Role / title", "text", false, e, false, PERSON),
                col("personStatus", "Status", "text", false, e, false, PERSON),
                col("hireDate", "Hire date", "date", false, e, false, PERSON),
                col("lastWorkingDay", "Last working day", "date", false, e, false, PERSON),
                col("onLineFrom", "On the line from", "date", false, e, false, PERSON),
                col("onLineTo", "On the line until", "date", false, e, false, PERSON),
                col("unitPrice", "Unit price (monthly)", "money", true, e, false, PERSON)));
        if (!Access.seesUnitPrice()) c.removeIf(x -> List.of("lineRate", "runRate", "unitPrice").contains(x.key()));
        if (Access.seesSalary()) c.add(col("salary", "Salary", "money", true, e, false, PERSON));
        if (Access.seesMargins()) c.add(col("margin", "Margin (price − salary)", "money", true, e, false, PERSON));
        return c;
    }

    DatasetInfo info() {
        return new DatasetInfo(KEY, "Projects, POs & people (custom)",
                "Projects with their POs' start and end dates, headcount from the PO lines, candidates per line, who is hired and still working, vacancies and more. Pick the level, layout and columns.",
                List.of(new Option("project", "Projects"), new Option("po", "Projects → POs"), new Option("line", "Projects → POs → lines"),
                        new Option("person", "Projects → POs → lines → people")),
                List.of(new Option("all", "All POs"), new Option("overlap", "Running during the period"),
                        new Option("starting", "Starting in the period"), new Option("ending", "Ending in the period")),
                columns(), DEFAULTS, true);
    }

    private static boolean available(Column c, int level, boolean outline) {
        if (outline) return c.levels().stream().anyMatch(l -> l <= level);
        return c.levels().contains(level) || (c.inherit() && c.levels().stream().anyMatch(l -> l < level));
    }

    // ================================================================== run

    @Transactional(readOnly = true)
    public ReportResult run(LocalDate from, LocalDate to, ReportRequest req) {
        int level = req.groupBy() == null || req.groupBy().isBlank() ? PO : LEVELS.indexOf(req.groupBy());
        if (level < 0) throw ApiException.rule("Unknown level.", Map.of("groupBy", "Choose projects, POs, lines or people."));
        boolean outline = !"table".equals(req.layout());
        String filter = req.filter() == null || req.filter().isBlank() ? "all" : req.filter();
        String people = req.people() == null || req.people().isBlank() ? "current" : req.people();
        if (!List.of("current", "period", "all").contains(people))
            throw ApiException.rule("Unknown people option.", Map.of("people", "Choose current, period or all."));
        String status = req.status() == null || req.status().isBlank() ? null : req.status();
        LocalDate today = clock.today();
        List<WaitingForPoService.Stay> stays = waitingForPo.stays();
        // still on a PO that ended: they are on its line already, only marked
        Ctx c = new Ctx(from, to, to, today, people, stays.stream().filter(s -> s.ended() != null && s.covers(to)).map(s -> s.ended().getId()).collect(Collectors.toSet()));

        Map<Long, List<PoAssignment>> byLine = assignments.findAllWithDetails().stream()
                .collect(Collectors.groupingBy(a -> a.getLineItem().getId()));
        Map<Long, List<VacantPosition>> vacanciesByLine = vacancies.findAllWithDetails().stream().filter(VacantPosition::hasPo)
                .collect(Collectors.groupingBy(v -> v.getLineItem().getId()));

        // ---- the tree: project -> PO -> line -> person
        Map<Long, Node> projectNodes = new HashMap<>();
        for (Project p : projects.findAll()) {
            if (req.projectId() != null && !req.projectId().equals(p.getId())) continue;
            if (req.clientId() != null && (p.getClient() == null || !req.clientId().equals(p.getClient().getId()))) continue;
            projectNodes.put(p.getId(), new Node(PROJECT, p.getName(), p));
        }
        Set<String> currencies = new TreeSet<>();
        for (PurchaseOrder po : orders.findAllWithDetails()) {
            Node pn = projectNodes.get(po.getProject().getId());
            if (pn == null) continue;
            if (status != null && !po.displayStatus(today).equalsIgnoreCase(status)) continue;
            boolean keep = switch (filter) {
                case "overlap" -> !po.getStartDate().isAfter(to) && !po.getEndDate().isBefore(from);
                case "starting" -> between(po.getStartDate(), from, to);
                case "ending" -> between(po.getEndDate(), from, to);
                default -> true;
            };
            if (!keep) continue;
            currencies.add(po.getCurrency());
            Node poNode = new Node(PO, "PO " + po.getPoNumber(), null);
            List<PoLineItem> lines = new ArrayList<>(po.getLineItems());
            lines.sort((x, y) -> naturalCompare(x.getLineNumber(), y.getLineNumber()));
            for (PoLineItem li : lines)
                poNode.children.add(lineNode(li, byLine.getOrDefault(li.getId(), List.of()), vacanciesByLine.getOrDefault(li.getId(), List.of()), c, level));
            fillPo(poNode, po, today);
            pn.children.add(poNode);
        }
        // people without a PO: a group of their own under the project, unless what is asked for is about POs
        if (status == null && ("all".equals(filter) || "overlap".equals(filter)))
            for (Node pn : projectNodes.values()) {
                Node held = heldNode(stays.stream().filter(s -> s.ended() == null && s.project() != null && s.project().getId().equals(pn.project.getId())).toList(), c, level);
                if (held == null) continue;
                if (held.own.get("currency") != null) currencies.add((String) held.own.get("currency"));
                pn.children.add(held);
            }
        boolean showEmpty = "all".equals(filter) && status == null;    // projects without POs only when nothing narrows the list
        List<Node> roots = projectNodes.values().stream().filter(n -> showEmpty || !n.children.isEmpty())
                .sorted(Comparator.comparing(n -> n.item, String.CASE_INSENSITIVE_ORDER)).collect(Collectors.toList());
        for (Node pn : roots) {
            pn.children.sort(Comparator.comparing((Node n) -> n.held).thenComparing(n -> (String) n.own.get("poNumber"), String.CASE_INSENSITIVE_ORDER));
            fillProject(pn, today);
        }
        boolean mixed = currencies.size() > 1;

        // ---- columns
        List<Column> all = columns();
        Set<String> wanted = new LinkedHashSet<>(req.columns() == null || req.columns().isEmpty() ? DEFAULTS : req.columns());
        if (!outline) wanted.add(List.of("project", "poNumber", "lineNumber", "employeeName").get(level));   // every row says what it is
        List<Column> cols = new ArrayList<>();
        if (outline) cols.add(new Column("item", List.of("Project", "Project / PO", "Project / PO / line", "Project / PO / line / person").get(level), "text", false));
        for (Column col : all)
            if (wanted.contains(col.key()) && available(col, level, outline) && !(outline && IDENTITY.contains(col.key()))) cols.add(col);

        // ---- rows
        List<Map<String, Object>> rows = new ArrayList<>();
        Set<String> inheritKeys = all.stream().filter(Column::inherit).map(Column::key).collect(Collectors.toSet());
        for (Node pn : roots) emit(pn, level, outline, rows, Map.of(), inheritKeys);
        // rows carry every figure of their item: unit prices leave them for people without "Unit prices"
        if (!Access.seesUnitPrice()) rows.forEach(r -> { r.remove("unitPrice"); r.remove("lineRate"); r.remove("runRate"); });

        // ---- totals: over the rows (table), or in the outline over the highest level that has the column (projects for
        //      counts, people for unit prices), so nothing is counted twice
        Map<String, Object> totals = new LinkedHashMap<>();
        for (Column col : cols) {
            int top = col.levels() == null || col.levels().isEmpty() ? PROJECT : Collections.min(col.levels());
            List<Map<String, Object>> base = outline ? rows.stream().filter(r -> Integer.valueOf(top).equals(r.get("_level"))).toList() : rows;
            if ("fillPct".equals(col.key())) totals.put("fillPct", pct(sumLong(base, "_onLine"), sumDec(base, "headcount")));
            if (!col.total()) continue;
            switch (col.type()) {
                case "money" -> { if (!mixed) totals.put(col.key(), money(sumDec(base, col.key()))); }
                case "num" -> totals.put(col.key(), hc(sumDec(base, col.key())));
                default -> totals.put(col.key(), sumLong(base, col.key()));
            }
        }

        // ---- highlights (on screen and on the PDF's first page)
        long pos = sumLong(roots.stream().map(n -> n.own).toList(), "pos");
        long lineCount = roots.stream().mapToLong(n -> num(n.own.get("lines")).longValue()).sum();
        List<Map<String, Object>> projectRows = roots.stream().map(n -> n.own).toList();
        long working = sumLong(projectRows, "working"), waiting = sumLong(projectRows, "waiting"), resigning = sumLong(projectRows, "resigning"), noPo = sumLong(projectRows, "noPo");
        BigDecimal headcount = sumDec(projectRows, "headcount");
        List<Highlight> highlights = new ArrayList<>(List.of(
                new Highlight("Projects", String.valueOf(roots.size()), pos + " PO" + (pos == 1 ? "" : "s") + " · " + lineCount + " line" + (lineCount == 1 ? "" : "s")),
                new Highlight("Headcount (PO lines)", plainNum(headcount), sumLong(projectRows, "freeSlots") + " free slot" + (sumLong(projectRows, "freeSlots") == 1 ? "" : "s")),
                new Highlight("Candidates assigned", String.valueOf(working + waiting), working + " working · " + waiting + " waiting to join"),
                new Highlight("Hired & working", String.valueOf(working),
                        (resigning > 0 ? resigning + " resigning · " : "") + (noPo > 0 ? noPo + " with no running PO · " : "") + (headcount.signum() > 0 ? pct(sumLong(projectRows, "_onLine"), headcount).toPlainString() + "% of headcount" : "no headcount")),
                new Highlight("Open vacancies", String.valueOf(sumLong(projectRows, "openVacancies")), "as of " + c.asOf)));
        if (!mixed && !currencies.isEmpty())
            highlights.add(new Highlight("PO value", plain(money(sumDec(projectRows, "value"))) + " " + currencies.iterator().next(),
                    Access.seesUnitPrice() ? "run rate " + plain(money(sumDec(projectRows, "runRate"))) + " / month" : "run rate hidden by your role"));

        // ---- notes
        List<String> notes = new ArrayList<>();
        notes.add("People are counted as of " + c.asOf + " (the period end). Candidates assigned = hired & working + waiting to join; resigning people are still working until their last day.");
        notes.add("Headcount comes from the PO lines. Free slots = headcount (rounded up per line) − candidates assigned − open vacancies. A project's start and end are its earliest PO start and latest PO end.");
        notes.add("Joined / left in period: people who started on or left a PO line between " + from + " and " + to + ".");
        if (noPo > 0) notes.add(noPo + (noPo == 1 ? " person works" : " people work") + " without a running PO and count as working: those with no PO yet are under \"" + ReportService.NO_PO + "\" at their temporary unit price, those whose PO ended stay on its line. They are not part of the filled %. " + ReportService.NOT_INVOICED);
        if (mixed) notes.add("The POs use different currencies (" + String.join(", ", currencies) + "): amounts are not added up across currencies, so mixed project and grand totals are left blank.");
        if (!outline && level == PERSON) notes.add("Each row is one person on one PO line. Line figures (headcount, vacancies, value) show at line level or in the organized layout.");
        if (level == PERSON) notes.add(switch (people) {
            case "period" -> "People listed: everyone on a line at some point between " + from + " and " + to + ", and those waiting to join.";
            case "all" -> "People listed: everyone who was ever on each line.";
            default -> "People listed: those on each line on " + c.asOf + " (working or waiting to join).";
        });

        String title = List.of("Projects", "Projects & POs", "Projects, POs & lines", "Projects, POs, lines & people").get(level);
        String what = switch (filter) {
            case "overlap" -> "POs running " + from + " to " + to;
            case "starting" -> "POs starting " + from + " to " + to;
            case "ending" -> "POs ending " + from + " to " + to;
            default -> "all POs";
        };
        String subtitle = what + (status == null ? "" : " (" + status.toLowerCase(Locale.ROOT) + ")")
                + (req.projectId() == null ? "" : ", project " + roots.stream().findFirst().map(n -> n.item).orElse("?"))
                + (req.projectId() != null || req.clientId() == null ? "" : ", client " + clientName(req.clientId()))
                + " · people as of " + c.asOf;
        return new ReportResult(title, subtitle, cols, rows, totals, notes, outline ? "outline" : "table", highlights);
    }

    // ================================================================== building the tree

    /** One person's continuous time on one line (rate changes split an allocation in parts; they are joined again here). */
    private record Stint(Employee employee, LocalDate start, LocalDate end, List<PoAssignment> parts) {
        boolean covers(LocalDate d) { return !start.isAfter(d) && (end == null || !end.isBefore(d)); }
        BigDecimal rateAt(LocalDate d) {
            PoAssignment hit = parts.get(parts.size() - 1);
            for (PoAssignment a : parts) if (!a.getStartDate().isAfter(d) && (a.getEndDate() == null || !a.getEndDate().isBefore(d))) hit = a;
            return hit.getMonthlyRate();
        }
    }

    private static List<Stint> stints(List<PoAssignment> as) {
        Map<Long, List<PoAssignment>> byEmployee = new HashMap<>();
        for (PoAssignment a : as) {
            if (!a.isActive() && a.getEndDate() == null) continue;   // closed without an end: never ran
            byEmployee.computeIfAbsent(a.getEmployee().getId(), k -> new ArrayList<>()).add(a);
        }
        List<Stint> out = new ArrayList<>();
        for (List<PoAssignment> list : byEmployee.values()) {
            list.sort(Comparator.comparing(PoAssignment::getStartDate));
            List<PoAssignment> parts = new ArrayList<>();
            LocalDate start = null, end = null;
            for (PoAssignment a : list) {
                boolean joins = !parts.isEmpty() && (end == null || !a.getStartDate().isAfter(end.plusDays(1)));
                if (!joins && !parts.isEmpty()) { out.add(new Stint(parts.get(0).getEmployee(), start, end, parts)); parts = new ArrayList<>(); }
                if (parts.isEmpty()) { start = a.getStartDate(); end = a.getEndDate(); }
                else end = end == null || a.getEndDate() == null ? null : (a.getEndDate().isAfter(end) ? a.getEndDate() : end);
                parts.add(a);
            }
            if (!parts.isEmpty()) out.add(new Stint(parts.get(0).getEmployee(), start, end, parts));
        }
        out.sort(Comparator.comparing((Stint s) -> Objects.toString(s.employee().getFullName(), ""), String.CASE_INSENSITIVE_ORDER)
                .thenComparing(Stint::start));
        return out;
    }

    /** Who counts as what on the snapshot day. */
    private record Ctx(LocalDate from, LocalDate to, LocalDate asOf, LocalDate today, String people, Set<Long> poEnded) {
        /** Working on a PO that is over, with no decision yet. */
        boolean onEndedPo(Stint s) { return working(s) && s.parts().stream().anyMatch(a -> poEnded.contains(a.getId())); }
        boolean working(Stint s) {
            Employee e = s.employee();
            return s.covers(asOf) && e.getHireDate() != null && !e.getHireDate().isAfter(asOf)
                    && (e.getLastWorkingDay() == null || !e.getLastWorkingDay().isBefore(asOf));
        }
        boolean waiting(Stint s) {
            Employee e = s.employee();
            if (e.getHireDate() == null || !e.getHireDate().isAfter(asOf)) return false;
            if (s.end() != null && s.end().isBefore(asOf)) return false;
            if (e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(e.getHireDate())) return false;  // withdrew before joining
            if (e.getStatus() == EmployeeStatus.RESIGNED && e.getLastWorkingDay() == null) return false;
            // looking back: only people already allocated on that day
            return !asOf.isBefore(today) || !day(s.parts().get(0).getCreatedAt()).isAfter(asOf);
        }
        boolean resigning(Stint s) {
            Employee e = s.employee();
            if (!working(s)) return false;
            // marked as resigned without a last working day yet: resigning from the day it was recorded
            if (e.getStatus() == EmployeeStatus.RESIGNING && e.getLastWorkingDay() == null)
                return e.getResignationRecordedOn() == null || !e.getResignationRecordedOn().isAfter(asOf);
            return e.getLastWorkingDay() != null
                    && (e.getStatus() == EmployeeStatus.RESIGNING || e.getStatus() == EmployeeStatus.RESIGNED)
                    && (e.getResignedOn() == null || !e.getResignedOn().isAfter(asOf));
        }
        boolean open(VacantPosition v) {
            if (!asOf.isBefore(today)) return v.getStatus().isLive();
            if (day(v.getCreatedAt()).isAfter(asOf)) return false;
            return v.getStatus().isLive() || (v.getStatus() == VacancyStatus.FILLED && v.getFilledAt() != null && v.getFilledAt().isAfter(asOf));
        }
        boolean listed(Stint s) {
            return switch (people) {
                case "all" -> true;
                case "period" -> (!s.start().isAfter(to) && (s.end() == null || !s.end().isBefore(from))) || waiting(s);
                default -> working(s) || waiting(s);
            };
        }
        String status(Stint s) {
            Employee e = s.employee();
            if (working(s)) return (resigning(s) ? "Resigning" : "Working") + (onEndedPo(s) ? " · PO ended" : "");
            if (waiting(s)) return "Waiting to join";
            if (e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(asOf) && (s.end() == null || !s.end().isBefore(e.getLastWorkingDay())))
                return "Left the company";
            if (s.start().isAfter(asOf)) return "Not started";
            return "Moved off the line";
        }
    }

    private static LocalDate day(java.time.Instant i) { return i == null ? LocalDate.MIN : i.atZone(ZoneId.systemDefault()).toLocalDate(); }

    private static final class Node {
        final int level;
        final String item;
        final Project project;
        final Map<String, Object> own = new LinkedHashMap<>();
        final List<Node> children = new ArrayList<>();
        /** The people without a PO, shown where a PO would be. */
        boolean held;
        Node(int level, String item, Project project) { this.level = level; this.item = item; this.project = project; }
    }

    private Node lineNode(PoLineItem li, List<PoAssignment> as, List<VacantPosition> vs, Ctx c, int level) {
        Node n = new Node(LINE, "Line " + li.getLineNumber() + (li.getDescription() == null || li.getDescription().isBlank() ? "" : " · " + li.getDescription()), null);
        Map<String, Object> m = n.own;
        m.put("lineNumber", li.getLineNumber()); m.put("description", li.getDescription()); m.put("lineRate", money(li.getMonthlyRate()));
        BigDecimal headcount = li.getHeadcount() == null ? BigDecimal.ZERO : li.getHeadcount();
        long working = 0, waiting = 0, resigning = 0, joined = 0, left = 0, noPo = 0;
        BigDecimal run = BigDecimal.ZERO;
        List<String> names = new ArrayList<>();
        for (Stint s : stints(as)) {
            boolean w = c.working(s), wt = !w && c.waiting(s), r = w && c.resigning(s);
            boolean j = between(s.start(), c.from(), c.to()), l = s.end() != null && between(s.end(), c.from(), c.to());
            BigDecimal rate = s.rateAt(c.asOf());
            if (w) { working++; if (rate != null) run = run.add(rate); }
            if (wt) waiting++;
            if (r) resigning++;
            if (c.onEndedPo(s)) noPo++;
            if (j) joined++;
            if (l) left++;
            if (w || wt) names.add(s.employee().getFullName() + (wt ? " (waiting)" : r ? " (resigning)" : ""));
            if (level >= PERSON && c.listed(s)) n.children.add(personNode(s, c, w, wt, r, j, l, rate));
        }
        long open = vs.stream().filter(c::open).count();
        long free = Math.max(0, PurchaseOrderService.slots(headcount) - working - waiting - open);
        m.put("headcount", hc(headcount)); m.put("assigned", working + waiting); m.put("working", working); m.put("noPo", noPo); m.put("_onLine", working); m.put("waiting", waiting);
        m.put("resigning", resigning); m.put("openVacancies", open); m.put("freeSlots", free); m.put("fillPct", pct(working, headcount));
        m.put("joined", joined); m.put("left", left); m.put("names", names.isEmpty() ? null : String.join(", ", names));
        m.put("value", money(li.getAllocatedAmount())); m.put("runRate", money(run));
        return n;
    }

    /** The project's people without a PO, as if on a PO and a line of that name, so they show at every level; null when there are none. */
    private Node heldNode(List<WaitingForPoService.Stay> stays, Ctx c, int level) {
        Node line = new Node(LINE, "Waiting for a PO", null), po = new Node(PO, ReportService.NO_PO, null);
        long working = 0, waiting = 0, resigning = 0, joined = 0, left = 0, count = 0;
        BigDecimal run = BigDecimal.ZERO;
        String currency = null;
        List<String> names = new ArrayList<>();
        for (WaitingForPoService.Stay s : stays.stream().sorted(Comparator.comparing(s -> Objects.toString(s.employee().getFullName(), ""), String.CASE_INSENSITIVE_ORDER)).toList()) {
            Employee e = s.employee();
            boolean w = s.covers(c.asOf()), wt = !w && e.getHireDate() != null && e.getHireDate().isAfter(c.asOf());
            boolean r = w && e.getStatus() == EmployeeStatus.RESIGNING;
            // going on a PO line afterwards is joining that line, not joining or leaving twice
            boolean j = !s.uncovered() && between(s.from(), c.from(), c.to()), l = !s.uncovered() && between(s.to(), c.from(), c.to());
            boolean listed = switch (c.people()) {
                case "all" -> true;
                case "period" -> wt || (!s.from().isAfter(c.to()) && (s.to() == null || !s.to().isBefore(c.from())));
                default -> w || wt;
            };
            if (!w && !wt && !j && !l && !listed) continue;
            count++;
            if (w) { working++; if (s.price() != null) run = run.add(s.price()); }
            if (s.price() != null) currency = s.currency();
            if (wt) waiting++;
            if (r) resigning++;
            if (j) joined++;
            if (l) left++;
            if (w || wt) names.add(e.getFullName() + (wt ? " (waiting)" : r ? " (resigning)" : ""));
            if (level < PERSON || !listed) continue;
            Node n = new Node(PERSON, e.getFullName() + " · " + e.getEmployeeId(), null);
            Map<String, Object> m = n.own;
            m.put("employeeId", e.getEmployeeId()); m.put("employeeName", e.getFullName()); m.put("role", s.position().getRole());
            m.put("personStatus", w ? (r ? "Resigning" : "Working") + " · no PO yet" : wt ? "Waiting to join"
                    : s.uncovered() ? "On a PO since" : s.from().isAfter(c.asOf()) ? "Not started" : "Left the company");
            m.put("hireDate", e.getHireDate()); m.put("lastWorkingDay", e.getLastWorkingDay());
            m.put("onLineFrom", s.from()); m.put("onLineTo", s.to());
            m.put("unitPrice", money(s.price()));
            if (Access.seesSalary()) m.put("salary", money(e.getMonthlySalary()));
            if (Access.seesMargins()) m.put("margin", s.price() == null || e.getMonthlySalary() == null ? null : money(s.price().subtract(e.getMonthlySalary())));
            m.put("assigned", w || wt ? 1L : 0L); m.put("working", w ? 1L : 0L); m.put("noPo", w ? 1L : 0L); m.put("waiting", wt ? 1L : 0L);
            m.put("resigning", r ? 1L : 0L); m.put("joined", j ? 1L : 0L); m.put("left", l ? 1L : 0L);
            m.put("runRate", money(w && s.price() != null ? s.price() : BigDecimal.ZERO));
            m.put("_noPo", true);
            line.children.add(n);
        }
        if (count == 0) return null;
        Map<String, Object> m = line.own;
        m.put("lineNumber", null); m.put("description", "Waiting for a PO"); m.put("headcount", hc(BigDecimal.ZERO));
        m.put("assigned", working + waiting); m.put("working", working); m.put("noPo", working); m.put("_onLine", 0L); m.put("waiting", waiting);
        m.put("resigning", resigning); m.put("openVacancies", 0L); m.put("freeSlots", 0L); m.put("fillPct", null);
        m.put("joined", joined); m.put("left", left); m.put("names", names.isEmpty() ? null : String.join(", ", names));
        m.put("value", null); m.put("runRate", money(run)); m.put("_noPo", true);
        po.held = true;
        po.children.add(line);
        po.own.put("poNumber", ReportService.NO_PO); po.own.put("currency", currency); po.own.put("lines", 0L);
        rollUp(po, true);
        po.own.put("value", null); po.own.put("_noPo", true);
        return po;
    }

    private Node personNode(Stint s, Ctx c, boolean w, boolean wt, boolean r, boolean j, boolean l, BigDecimal rate) {
        Employee e = s.employee();
        Node n = new Node(PERSON, e.getFullName() + " · " + e.getEmployeeId(), null);
        Map<String, Object> m = n.own;
        m.put("employeeId", e.getEmployeeId()); m.put("employeeName", e.getFullName()); m.put("role", e.getRole());
        m.put("personStatus", c.status(s)); m.put("hireDate", e.getHireDate()); m.put("lastWorkingDay", e.getLastWorkingDay());
        m.put("onLineFrom", s.start());
        m.put("onLineTo", s.end() != null ? s.end() : e.getLastWorkingDay());
        m.put("unitPrice", money(rate));
        if (Access.seesSalary()) m.put("salary", money(e.getMonthlySalary()));
        if (Access.seesMargins()) m.put("margin", rate == null || e.getMonthlySalary() == null ? null : money(rate.subtract(e.getMonthlySalary())));
        m.put("assigned", w || wt ? 1L : 0L); m.put("working", w ? 1L : 0L); m.put("noPo", c.onEndedPo(s) ? 1L : 0L); m.put("waiting", wt ? 1L : 0L); m.put("resigning", r ? 1L : 0L);
        if (c.onEndedPo(s)) m.put("_noPo", true);
        m.put("joined", j ? 1L : 0L); m.put("left", l ? 1L : 0L);
        m.put("runRate", w ? money(rate) : money(BigDecimal.ZERO));
        return n;
    }

    private void fillPo(Node n, PurchaseOrder po, LocalDate today) {
        Map<String, Object> m = n.own;
        m.put("poNumber", po.getPoNumber());
        m.put("poStatus", statusLabel(po.displayStatus(today)));
        m.put("spoc", po.getSpocName());
        m.put("startDate", po.getStartDate()); m.put("endDate", po.getEndDate());
        m.put("months", PurchaseOrderService.poMonths(po));
        m.put("daysToEnd", po.getEndDate().isBefore(today) ? null : ChronoUnit.DAYS.between(today, po.getEndDate()));
        m.put("currency", po.getCurrency());
        m.put("lines", (long) n.children.size());
        rollUp(n, true);
        m.put("value", money(po.getTotalValue()));
    }

    private void fillProject(Node n, LocalDate today) {
        Map<String, Object> m = n.own;
        m.put("project", n.project.getName()); m.put("client", n.project.getClientName());
        LocalDate start = n.children.stream().map(c -> (LocalDate) c.own.get("startDate")).filter(Objects::nonNull).min(Comparator.naturalOrder()).orElse(null);
        LocalDate end = n.children.stream().map(c -> (LocalDate) c.own.get("endDate")).filter(Objects::nonNull).max(Comparator.naturalOrder()).orElse(null);
        m.put("startDate", start); m.put("endDate", end);
        m.put("months", start == null ? null : Math.max(1, ChronoUnit.MONTHS.between(start.withDayOfMonth(1), end.withDayOfMonth(1)) + 1));
        m.put("daysToEnd", end == null || end.isBefore(today) ? null : ChronoUnit.DAYS.between(today, end));
        Set<String> curs = n.children.stream().map(c -> (String) c.own.get("currency")).filter(Objects::nonNull).collect(Collectors.toCollection(TreeSet::new));
        m.put("currency", curs.isEmpty() ? null : curs.size() == 1 ? curs.iterator().next() : "Mixed");
        m.put("pos", n.children.stream().filter(c -> !c.held).count());
        m.put("lines", sumLong(n.children.stream().map(c -> c.own).toList(), "lines"));
        rollUp(n, curs.size() <= 1);
    }

    /** A parent adds up its children's counts (and amounts, when they share one currency). */
    private static void rollUp(Node n, boolean sameCurrency) {
        List<Map<String, Object>> kids = n.children.stream().map(c -> c.own).toList();
        Map<String, Object> m = n.own;
        BigDecimal headcount = sumDec(kids, "headcount");
        m.put("headcount", hc(headcount));
        for (String k : List.of("assigned", "working", "noPo", "_onLine", "waiting", "resigning", "openVacancies", "freeSlots", "joined", "left")) m.put(k, sumLong(kids, k));
        m.put("fillPct", pct(sumLong(kids, "_onLine"), headcount));
        m.put("value", sameCurrency ? money(sumDec(kids, "value")) : null);
        m.put("runRate", sameCurrency ? money(sumDec(kids, "runRate")) : null);
    }

    private static void emit(Node n, int level, boolean outline, List<Map<String, Object>> rows, Map<String, Object> inherited, Set<String> inheritKeys) {
        if (n.level > level) return;
        if (outline) {
            Map<String, Object> r = new LinkedHashMap<>(n.own);
            r.put("item", n.item); r.put("_level", n.level);
            rows.add(r);
            for (Node c : n.children) emit(c, level, true, rows, Map.of(), inheritKeys);
            return;
        }
        Map<String, Object> carry = new HashMap<>(inherited);
        n.own.forEach((k, v) -> { if (inheritKeys.contains(k)) carry.put(k, v); });
        if (n.level == level) {
            Map<String, Object> r = new LinkedHashMap<>(carry);
            r.putAll(n.own);
            rows.add(r);
            return;
        }
        for (Node c : n.children) emit(c, level, false, rows, carry, inheritKeys);
    }

    // ================================================================== helpers

    private static String statusLabel(String s) {
        return switch (s) { case "ACTIVE" -> "Active"; case "ENDED" -> "Ended"; case "CLOSED" -> "Closed"; default -> s; };
    }

    private static boolean between(LocalDate d, LocalDate from, LocalDate to) { return d != null && !d.isBefore(from) && !d.isAfter(to); }

    /** "2" before "10"; text line numbers alphabetically. */
    static int naturalCompare(String a, String b) {
        String x = Objects.toString(a, "").trim(), y = Objects.toString(b, "").trim();
        try { return Long.compare(Long.parseLong(x), Long.parseLong(y)); }
        catch (NumberFormatException e) { return x.compareToIgnoreCase(y); }
    }

    private static Number num(Object v) { return v instanceof Number n ? n : 0L; }

    private static long sumLong(List<Map<String, Object>> rows, String key) {
        return rows.stream().map(r -> r.get(key)).filter(v -> v instanceof Number).mapToLong(v -> ((Number) v).longValue()).sum();
    }

    private static BigDecimal sumDec(List<Map<String, Object>> rows, String key) {
        BigDecimal t = BigDecimal.ZERO;
        for (Map<String, Object> r : rows) {
            Object v = r.get(key);
            if (v instanceof BigDecimal b) t = t.add(b);
            else if (v instanceof Number n) t = t.add(BigDecimal.valueOf(n.longValue()));
        }
        return t;
    }

    private static BigDecimal pct(long part, BigDecimal whole) {
        return whole == null || whole.signum() <= 0 ? null : BigDecimal.valueOf(part).multiply(BigDecimal.valueOf(100)).divide(whole, 1, RoundingMode.HALF_UP);
    }

    private static BigDecimal hc(BigDecimal v) {
        BigDecimal s = v.setScale(2, RoundingMode.HALF_UP).stripTrailingZeros();
        return s.scale() < 0 ? s.setScale(0) : s;
    }

    private static BigDecimal money(BigDecimal v) { return v == null ? null : v.setScale(2, RoundingMode.HALF_UP); }

    /** An amount for a headline: 1,234,567.50 */
    private static String plain(BigDecimal v) {
        return v == null ? "-" : new DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(Locale.ENGLISH)).format(v);
    }

    /** A count that may have decimals (headcount 2.5): 1,234.5 */
    private static String plainNum(BigDecimal v) {
        return v == null ? "-" : new DecimalFormat("#,##0.##", DecimalFormatSymbols.getInstance(Locale.ENGLISH)).format(v);
    }

    private String clientName(Long clientId) {
        return projects.findAll().stream().map(Project::getClient).filter(c -> c != null && clientId.equals(c.getId()))
                .map(com.poms.domain.Client::getName).findFirst().orElse("(no projects)");
    }
}
