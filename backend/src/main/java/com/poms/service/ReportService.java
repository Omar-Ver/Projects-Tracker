package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.security.Access;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Reports built from a definition: a dataset, a period, a grouping, filters and (for lists) the columns wanted.
 * <ul>
 *   <li>workforce - headcount, hires, resignations, salaries, billing and margin by month, or by project / PO / team / role;</li>
 *   <li>employees - one row per person with the columns chosen;</li>
 *   <li>pos - purchase orders (or their lines): slots, people, open vacancies, value, monthly run rate;</li>
 *   <li>billing - issued invoices by month / project / PO.</li>
 * </ul>
 * Salary figures need "Salaries & budgets", contact columns "Contact details", billing "Monthly Invoices";
 * what a role can't see is left out and the report says so.
 */
@Service
public class ReportService {

    /**
     * @param layout "outline" (projects, POs, lines and people as an organized tree) or "table" (one row each); custom report only
     * @param people which people a person-level custom report lists: "current", "period" or "all"
     */
    public record ReportRequest(String dataset, LocalDate from, LocalDate to, String groupBy, Long projectId,
                                String status, String filter, List<String> columns, String layout, String people,
                                String sortBy, String sortDir, Boolean compact, List<String> pdfSections, ChartSpec chart, Long clientId) {
        public ReportRequest(String dataset, LocalDate from, LocalDate to, String groupBy, Long projectId,
                             String status, String filter, List<String> columns, String layout, String people) {
            this(dataset, from, to, groupBy, projectId, status, filter, columns, layout, people, null, null, null, null, null, null);
        }
    }

    /** The chart on screen, sent with a PDF export so the PDF can draw it: kind, axis labels and up to three series. */
    public record ChartSpec(String kind, String title, String type, List<String> categories, List<ChartSeries> series) {}
    public record ChartSeries(String label, List<BigDecimal> values) {}

    /**
     * type: text | int | num (decimal) | money | date | pct. total: summing this column across rows means something.
     * group, levels and inherit only matter for the custom report's column picker: the section it is listed in, the levels
     * (0 project, 1 PO, 2 line, 3 person) whose rows have it, and whether a flat table repeats it on the rows below.
     */
    public record Column(String key, String label, String type, boolean total, String group, List<Integer> levels, boolean inherit) {
        public Column(String key, String label, String type, boolean total) { this(key, label, type, total, null, null, false); }
    }

    /** A headline figure shown above the table and on the PDF's first page. */
    public record Highlight(String label, String value, String sub) {}

    /**
     * Rows of an "outline" report carry "_level" (0 project, 1 PO, 2 line, 3 person): exports indent and group them.
     */
    public record ReportResult(String title, String subtitle, List<Column> columns, List<Map<String, Object>> rows,
                               Map<String, Object> totals, List<String> notes, String layout, List<Highlight> highlights) {
        public ReportResult(String title, String subtitle, List<Column> columns, List<Map<String, Object>> rows,
                            Map<String, Object> totals, List<String> notes) {
            this(title, subtitle, columns, rows, totals, notes, "table", List.of());
        }
    }

    public record Option(String key, String label) {}
    public record DatasetInfo(String key, String label, String description, List<Option> groupBys, List<Option> filters,
                              List<Column> columns, List<String> defaultColumns, boolean usesPeriod) {}
    public record Options(List<DatasetInfo> datasets, List<Option> projects, LocalDate today) {}

    private final EmployeeRepository employees;
    private final PoAssignmentRepository assignments;
    private final SalaryChangeRepository salaryChanges;
    private final VacantPositionRepository vacancies;
    private final PurchaseOrderRepository orders;
    private final InvoiceRepository invoices;
    private final ProjectRepository projects;
    private final ClockService clock;
    private final ProjectReportService projectReport;
    private final WaitingForPoService waitingForPo;

    public ReportService(EmployeeRepository employees, PoAssignmentRepository assignments, SalaryChangeRepository salaryChanges,
                         VacantPositionRepository vacancies, PurchaseOrderRepository orders, InvoiceRepository invoices,
                         ProjectRepository projects, ClockService clock, ProjectReportService projectReport, WaitingForPoService waitingForPo) {
        this.waitingForPo = waitingForPo;
        this.employees = employees; this.assignments = assignments; this.salaryChanges = salaryChanges; this.vacancies = vacancies;
        this.orders = orders; this.invoices = invoices; this.projects = projects; this.clock = clock; this.projectReport = projectReport;
    }

    // ================================================================== options

    private static final List<Option> WORKFORCE_GROUPS = List.of(new Option("month", "Month"), new Option("project", "Project"),
            new Option("po", "PO number"), new Option("team", "Team"), new Option("role", "Role / title"));

    @Transactional(readOnly = true)
    public Options options() {
        List<DatasetInfo> out = new ArrayList<>();
        out.add(projectReport.info());
        out.add(new DatasetInfo("workforce", "Workforce & payroll", "Headcount, hires, resignations, salaries, billing and margin",
                WORKFORCE_GROUPS, List.of(), workforceColumns("month"), List.of(), true));
        List<Column> empCols = employeeColumns();
        out.add(new DatasetInfo("employees", "Employee list", "One row per person, with the columns you choose",
                List.of(), List.of(new Option("all", "Everyone"), new Option("active", "Working at the end of the period"),
                new Option("hired", "Hired in the period"), new Option("left", "Last working day in the period")),
                empCols, EMPLOYEE_DEFAULTS, true));
        out.add(new DatasetInfo("pos", "POs & vacancies", "Slots, people, open vacancies, value and monthly run rate",
                List.of(new Option("po", "Per PO"), new Option("line", "Per PO line")),
                List.of(new Option("all", "All POs"), new Option("overlap", "Running during the period"), new Option("ending", "Ending in the period")),
                poColumns("po"), List.of(), true));
        if (Access.can(Permission.SEE_INVOICES))
            out.add(new DatasetInfo("billing", "Invoiced amounts", "Issued invoices by month, project or PO",
                    List.of(new Option("month", "Month"), new Option("project", "Project"), new Option("po", "PO number")),
                    List.of(), billingColumns("month"), List.of(), true));
        List<Option> ps = projects.findAll().stream().sorted(Comparator.comparing(Project::getName))
                .map(p -> new Option(String.valueOf(p.getId()), p.getName())).toList();
        return new Options(out, ps, clock.today());
    }

    // ================================================================== run

    @Transactional(readOnly = true)
    public ReportResult run(ReportRequest req) {
        String ds = req.dataset() == null ? "workforce" : req.dataset();
        LocalDate today = clock.today();
        LocalDate to = req.to() != null ? req.to() : today;
        LocalDate from = req.from() != null ? req.from() : to.minusMonths(11).withDayOfMonth(1);
        if (from.isAfter(to)) throw ApiException.rule("The period starts after it ends.", Map.of("from", "Pick a start date before the end date."));
        if (ChronoUnit.MONTHS.between(YearMonth.from(from), YearMonth.from(to)) > 120)
            throw ApiException.rule("Period too long.", Map.of("from", "Use at most 10 years."));
        ReportResult r = switch (ds) {
            case "workforce" -> workforce(from, to, req);
            case "employees" -> employeeList(from, to, req);
            case "pos" -> poReport(from, to, req);
            case "billing" -> billing(from, to, req);
            case ProjectReportService.KEY -> projectReport.run(from, to, req);
            default -> throw ApiException.rule("Unknown report.", Map.of("dataset", "Choose one of the listed reports."));
        };
        return ReportArranger.arrange(r, req);
    }

    // ================================================================== workforce

    private List<Column> workforceColumns(String groupBy) {
        boolean sal = Access.seesSalary(), mar = Access.seesMargins();
        List<Column> c = new ArrayList<>();
        c.add(new Column("key", groupLabel(groupBy), "text", false));
        boolean month = "month".equals(groupBy);
        c.add(new Column("headcount", month ? "Headcount (month end)" : "Headcount (period end)", "int", !month));
        c.add(new Column("noPo", "Of them, no running PO", "int", !month));
        c.add(new Column("hires", "Hires", "int", true));
        c.add(new Column("leavers", "Resignations / leavers", "int", true));
        c.add(new Column("net", "Net change", "int", true));
        if (Access.seesUnitPrice()) c.add(new Column("billing", "Monthly billing (unit prices)", "money", !month));
        if (Access.seesUnitPrice()) c.add(new Column("noPoBilling", "Of it, no running PO", "money", !month));
        if (sal) {
            c.add(new Column("salary", "Monthly salaries", "money", !month));
            c.add(new Column("avgSalary", "Average salary", "money", false));
        }
        if (mar) {
            c.add(new Column("margin", "Monthly margin", "money", !month));
            c.add(new Column("marginPct", "Margin %", "pct", false));
        }
        return c;
    }

    private ReportResult workforce(LocalDate from, LocalDate to, ReportRequest req) {
        String groupBy = req.groupBy() == null ? "month" : req.groupBy();
        if (WORKFORCE_GROUPS.stream().noneMatch(o -> o.key().equals(groupBy)))
            throw ApiException.rule("Unknown grouping.", Map.of("groupBy", "Choose month, project, PO, team or role."));
        Data d = load();
        boolean sal = Access.seesSalary(), mar = Access.seesMargins();
        List<Map<String, Object>> rows = new ArrayList<>();
        Set<Long> pid = scope(req);
        if ("month".equals(groupBy)) {
            for (YearMonth m = YearMonth.from(from); !m.isAfter(YearMonth.from(to)); m = m.plusMonths(1)) {
                // a month that runs past the period end (usually the current month) is counted up to that day
                LocalDate start = m.atDay(1).isBefore(from) ? from : m.atDay(1), end = m.atEndOfMonth().isAfter(to) ? to : m.atEndOfMonth();
                Acc a = new Acc();
                for (Employee e : d.employees) {
                    Place at = d.placeAt(e, end);
                    if (active(e, end) && inProject(at, pid)) a.addWorking(at, d.salaryAt(e, end));
                    if (hiredIn(e, start, end) && inProject(d.firstPlace(e), pid)) a.hires++;
                    if (e.getLastWorkingDay() != null && between(e.getLastWorkingDay(), start, end) && inProject(d.placeAt(e, e.getLastWorkingDay()), pid)) a.leavers++;
                }
                rows.add(a.row(m.toString(), sal, mar));
            }
        } else {
            Map<String, Acc> groups = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
            for (Employee e : d.employees) {
                Place atEnd = d.placeAt(e, to);
                if (active(e, to) && inProject(atEnd, pid)) groups.computeIfAbsent(key(groupBy, e, atEnd), k -> new Acc()).addWorking(atEnd, d.salaryAt(e, to));
                if (hiredIn(e, from, to)) {
                    Place first = d.firstPlace(e);
                    if (inProject(first, pid)) groups.computeIfAbsent(key(groupBy, e, first), k -> new Acc()).hires++;
                }
                if (e.getLastWorkingDay() != null && between(e.getLastWorkingDay(), from, to)) {
                    Place last = d.placeAt(e, e.getLastWorkingDay());
                    if (inProject(last, pid)) groups.computeIfAbsent(key(groupBy, e, last), k -> new Acc()).leavers++;
                }
            }
            groups.forEach((k, a) -> rows.add(a.row(k, sal, mar)));
        }
        List<Column> cols = workforceColumns(groupBy);
        List<String> notes = new ArrayList<>();
        notes.add("Headcount, billing and salaries are snapshots on the " + ("month".equals(groupBy) ? "last day of each month (the period's last day, " + to + ", for the final month)" : "last day of the period (" + to + ")")
                + "; hires and resignations count the dates that fall in each " + ("month".equals(groupBy) ? "month." : "group during the period."));
        notes.add("Billing = the monthly unit prices of the PO lines people are on (before day-based proration). Salaries use the salary in force on that day, including applied increases.");
        notes.add("People without a running PO count too: those with no PO yet at their temporary unit price (nothing when none was set), those whose PO ended at its last price. " + NOT_INVOICED);
        if (!sal || !mar) notes.add((!sal && !mar ? "Salaries and margins are" : !sal ? "Salaries are" : "Margins are") + " hidden by your role.");
        return new ReportResult("Workforce & payroll by " + groupLabel(groupBy).toLowerCase(Locale.ROOT), period(from, to, req), cols, rows, totals(cols, rows), notes);
    }

    /** Accumulates one row of the workforce report. */
    private static final class Acc {
        int headcount, hires, leavers, withSalary, noPo;
        BigDecimal billing = BigDecimal.ZERO, noPoBilling = BigDecimal.ZERO, salary = BigDecimal.ZERO;
        void addWorking(Place p, BigDecimal s) {
            headcount++;
            boolean without = p != null && p.state() != null;
            if (without) noPo++;
            if (p != null && p.price() != null) {
                billing = billing.add(p.price());
                if (without) noPoBilling = noPoBilling.add(p.price());
            }
            if (s != null) { salary = salary.add(s); withSalary++; }
        }
        Map<String, Object> row(String key, boolean sal, boolean mar) {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("key", key); r.put("headcount", headcount); r.put("noPo", noPo); r.put("hires", hires); r.put("leavers", leavers); r.put("net", hires - leavers);
            if (Access.seesUnitPrice()) { r.put("billing", money(billing)); r.put("noPoBilling", money(noPoBilling)); }
            if (sal) {
                r.put("salary", money(salary));
                r.put("avgSalary", withSalary == 0 ? null : money(salary.divide(BigDecimal.valueOf(withSalary), 2, RoundingMode.HALF_UP)));
            }
            if (mar) {
                BigDecimal margin = billing.subtract(salary);
                r.put("margin", money(margin));
                r.put("marginPct", billing.signum() == 0 ? null : margin.multiply(BigDecimal.valueOf(100)).divide(billing, 1, RoundingMode.HALF_UP));
            }
            return r;
        }
    }

    private static String key(String groupBy, Employee e, Place p) {
        String v = switch (groupBy) {
            case "project" -> p == null || p.project() == null ? null : p.project().getName();
            case "po" -> p == null ? null : p.poNumber() == null ? NO_PO : p.poNumber();
            case "team" -> e.getTeam();
            case "role" -> e.getRole();
            default -> null;
        };
        return v == null || v.isBlank() ? "(none)" : v.trim();
    }

    private static String groupLabel(String g) {
        return switch (g == null ? "" : g) {
            case "project" -> "Project"; case "po" -> "PO number"; case "team" -> "Team"; case "role" -> "Role"; case "line" -> "PO line";
            default -> "Month";
        };
    }

    // ================================================================== employee list

    private static final Map<String, Permission> FIELD_COLS = Map.of("positionBudget", Permission.SEE_POSITION_BUDGET,
            "salary", Permission.SEE_SALARY, "margin", Permission.SEE_MARGINS, "unitPrice", Permission.SEE_UNIT_PRICE);
    private static final List<String> EMPLOYEE_DEFAULTS = List.of("employeeId", "fullName", "role", "status", "project", "poNumber", "poState", "unitPrice", "hireDate", "lastWorkingDay");
    private static final List<String> CONTACT_COLS = List.of("email", "workEmail", "phone");

    private List<Column> employeeColumns() {
        List<Column> all = new ArrayList<>(List.of(
                new Column("employeeId", "HR code", "text", false), new Column("fullName", "Full name", "text", false),
                new Column("shortName", "Short name", "text", false), new Column("role", "Role / title", "text", false),
                new Column("team", "Team", "text", false), new Column("recruiter", "Recruiter", "text", false), new Column("seniority", "Seniority", "text", false),
                new Column("status", "Status", "text", false), new Column("project", "Project", "text", false),
                new Column("poNumber", "PO number", "text", false), new Column("lineNumber", "PO line", "text", false), new Column("poState", "No running PO", "text", false),
                new Column("unitPrice", "Unit price (monthly)", "money", true), new Column("currency", "Currency", "text", false),
                new Column("positionBudget", "Position budget", "money", true), new Column("salary", "Current salary", "money", true),
                new Column("margin", "Margin (price − salary)", "money", true),
                new Column("hireDate", "Hire date", "date", false), new Column("lastWorkingDay", "Last working day", "date", false),
                new Column("contractEndDate", "Contract end", "date", false), new Column("tenureMonths", "Months of service", "int", false),
                new Column("resignationReason", "Resignation reason", "text", false), new Column("noticePeriod", "Notice period", "text", false),
                new Column("email", "Email", "text", false), new Column("workEmail", "Work e-mail", "text", false), new Column("phone", "Phone", "text", false)));
        boolean con = Access.seesContacts();
        all.removeIf(c -> (FIELD_COLS.containsKey(c.key()) && !Access.can(FIELD_COLS.get(c.key()))) || (!con && CONTACT_COLS.contains(c.key()))
                || ("margin".equals(c.key()) && !Access.seesMargins()));
        return all;
    }

    private ReportResult employeeList(LocalDate from, LocalDate to, ReportRequest req) {
        Data d = load();
        LocalDate today = clock.today();
        List<Column> available = employeeColumns();
        List<String> wanted = req.columns() == null || req.columns().isEmpty()
                ? EMPLOYEE_DEFAULTS : req.columns();
        Map<String, Column> byKey = available.stream().collect(Collectors.toMap(Column::key, c -> c));
        List<Column> cols = wanted.stream().map(byKey::get).filter(Objects::nonNull).toList();
        if (cols.isEmpty()) throw ApiException.rule("Choose at least one column.", Map.of("columns", "Pick the columns to show."));
        List<String> notes = new ArrayList<>();
        if (wanted.stream().anyMatch(k -> !byKey.containsKey(k))) notes.add("Some columns are hidden by your role and were left out.");
        String filter = req.filter() == null ? "all" : req.filter();
        List<Map<String, Object>> rows = new ArrayList<>();
        Set<Long> scope = scope(req);
        int noPo = 0;
        for (Employee e : d.employees) {
            boolean keep = switch (filter) {
                case "active" -> active(e, to);
                case "hired" -> hiredIn(e, from, to);
                case "left" -> e.getLastWorkingDay() != null && between(e.getLastWorkingDay(), from, to);
                default -> true;
            };
            if (!keep) continue;
            if (req.status() != null && !req.status().isBlank() && !e.displayStatus(today).equalsIgnoreCase(req.status())) continue;
            // where they are now, on a PO or waiting for one; else the last PO they were on
            Place p = d.placeAt(e, "left".equals(filter) && e.getLastWorkingDay() != null ? e.getLastWorkingDay() : today);
            if (p == null) p = Place.on(d.lastAssignment(e), null);
            if (p == null) p = d.firstPlace(e);   // hired for later without a PO, or left without ever having one
            if (!inProject(p, scope)) continue;
            Map<String, Object> r = new LinkedHashMap<>();
            for (Column c : cols) r.put(c.key(), employeeValue(c.key(), e, p, today));
            if (p != null && p.state() != null) { r.put("_noPo", true); noPo++; }
            rows.add(r);
        }
        rows.sort(Comparator.comparing(r -> String.valueOf(r.getOrDefault("employeeId", r.getOrDefault("fullName", "")))));
        if (noPo > 0) notes.add(noPo + (noPo == 1 ? " person has" : " people have") + " no running PO (\"" + NO_PO + "\" or \"" + PO_ENDED + "\"); without a PO yet, the unit price is the temporary one. " + NOT_INVOICED);
        String what = switch (filter) {
            case "active" -> "working on " + to; case "hired" -> "hired " + from + " to " + to;
            case "left" -> "leaving " + from + " to " + to; default -> "everyone";
        };
        return new ReportResult("Employee list", what + projectText(req) + (req.status() == null || req.status().isBlank() ? "" : ", status " + req.status()),
                cols, rows, totals(cols, rows), notes);
    }

    private static Object employeeValue(String key, Employee e, Place p, LocalDate today) {
        return switch (key) {
            case "employeeId" -> e.getEmployeeId(); case "fullName" -> e.getFullName(); case "shortName" -> e.getShortName();
            case "role" -> e.getRole(); case "team" -> e.getTeam(); case "recruiter" -> e.getRecruiter(); case "seniority" -> e.getSeniority();
            case "status" -> e.statusLabel(today);
            case "project" -> p == null || p.project() == null ? null : p.project().getName();
            case "poNumber" -> p == null ? null : p.poNumber();
            case "lineNumber" -> p == null ? null : p.lineNumber();
            case "poState" -> p == null ? null : p.state();
            case "unitPrice" -> p == null ? null : money(p.price());
            case "currency" -> p == null ? null : p.currency();
            case "positionBudget" -> money(e.getPositionBudget());
            case "salary" -> money(e.getMonthlySalary());
            case "margin" -> p == null || p.price() == null || e.getMonthlySalary() == null ? null : money(p.price().subtract(e.getMonthlySalary()));
            case "hireDate" -> e.getHireDate(); case "lastWorkingDay" -> e.getLastWorkingDay(); case "contractEndDate" -> e.getContractEndDate();
            case "tenureMonths" -> e.getHireDate() == null ? null
                    : (int) ChronoUnit.MONTHS.between(e.getHireDate(), e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(today) ? e.getLastWorkingDay() : today);
            case "resignationReason" -> e.getResignationReason(); case "noticePeriod" -> e.getNoticePeriod();
            case "email" -> e.getEmail(); case "workEmail" -> e.getWorkEmail(); case "phone" -> e.getPhone();
            default -> null;
        };
    }

    // ================================================================== purchase orders

    private List<Column> poColumns(String groupBy) {
        boolean line = "line".equals(groupBy);
        List<Column> c = new ArrayList<>(List.of(new Column("poNumber", "PO number", "text", false)));
        if (line) { c.add(new Column("lineNumber", "Line", "text", false)); c.add(new Column("description", "Description", "text", false)); }
        c.addAll(List.of(new Column("project", "Project", "text", false), new Column("status", "Status", "text", false),
                new Column("startDate", "Start", "date", false), new Column("endDate", "End", "date", false),
                new Column("months", "Months", "int", false)));
        if (!line) c.add(new Column("lines", "Lines", "int", true));
        c.addAll(List.of(new Column("slots", "Headcount slots", "int", true), new Column("people", "People on it", "int", true),
                new Column("openVacancies", "Open vacancies", "int", true), new Column("freeSlots", "Free slots", "int", true),
                new Column("value", "PO value", "money", true), new Column("runRate", "Monthly run rate", "money", true),
                new Column("currency", "Currency", "text", false), new Column("daysToEnd", "Days to end", "int", false)));
        return c;
    }

    private ReportResult poReport(LocalDate from, LocalDate to, ReportRequest req) {
        String groupBy = "line".equals(req.groupBy()) ? "line" : "po";
        String filter = req.filter() == null ? "all" : req.filter();
        LocalDate today = clock.today();
        Map<Long, long[]> perLine = new HashMap<>();   // [people, openVacancies]
        Map<Long, BigDecimal> rate = new HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            if (!a.isActive()) continue;
            perLine.computeIfAbsent(a.getLineItem().getId(), k -> new long[2])[0]++;
            if (a.getMonthlyRate() != null) rate.merge(a.getLineItem().getId(), a.getMonthlyRate(), BigDecimal::add);
        }
        for (VacantPosition v : vacancies.findAllWithDetails())
            if (v.getStatus().isLive() && v.hasPo()) perLine.computeIfAbsent(v.getLineItem().getId(), k -> new long[2])[1]++;
        List<Map<String, Object>> rows = new ArrayList<>();
        Set<Long> scope = scope(req);
        for (PurchaseOrder po : orders.findAllWithDetails()) {
            if (scope != null && !scope.contains(po.getProject().getId())) continue;
            if (req.status() != null && !req.status().isBlank() && !po.displayStatus(today).equalsIgnoreCase(req.status())) continue;
            boolean keep = switch (filter) {
                case "overlap" -> !po.getStartDate().isAfter(to) && !po.getEndDate().isBefore(from);
                case "ending" -> between(po.getEndDate(), from, to);
                default -> true;
            };
            if (!keep) continue;
            long months = PurchaseOrderService.poMonths(po);
            Long daysToEnd = po.getEndDate().isBefore(today) ? null : ChronoUnit.DAYS.between(today, po.getEndDate());
            if ("line".equals(groupBy)) {
                for (PoLineItem li : po.getLineItems()) {
                    long[] u = perLine.getOrDefault(li.getId(), new long[2]);
                    long slots = PurchaseOrderService.slots(li.getHeadcount());
                    Map<String, Object> r = poRow(po, months, daysToEnd, today);
                    r.put("lineNumber", li.getLineNumber()); r.put("description", li.getDescription());
                    r.put("slots", slots); r.put("people", u[0]); r.put("openVacancies", u[1]); r.put("freeSlots", Math.max(0, slots - u[0] - u[1]));
                    r.put("value", money(li.getAllocatedAmount())); r.put("runRate", money(rate.getOrDefault(li.getId(), BigDecimal.ZERO)));
                    rows.add(r);
                }
            } else {
                long slots = 0, people = 0, open = 0;
                BigDecimal run = BigDecimal.ZERO;
                for (PoLineItem li : po.getLineItems()) {
                    long[] u = perLine.getOrDefault(li.getId(), new long[2]);
                    slots += PurchaseOrderService.slots(li.getHeadcount()); people += u[0]; open += u[1];
                    run = run.add(rate.getOrDefault(li.getId(), BigDecimal.ZERO));
                }
                Map<String, Object> r = poRow(po, months, daysToEnd, today);
                r.put("lines", po.getLineItems().size()); r.put("slots", slots); r.put("people", people); r.put("openVacancies", open);
                r.put("freeSlots", Math.max(0, slots - people - open)); r.put("value", money(po.getTotalValue())); r.put("runRate", money(run));
                rows.add(r);
            }
        }
        rows.sort(Comparator.comparing((Map<String, Object> r) -> String.valueOf(r.get("poNumber"))).thenComparing(r -> String.valueOf(r.getOrDefault("lineNumber", ""))));
        List<Column> cols = poColumns(groupBy);
        String what = switch (filter) { case "overlap" -> "running " + from + " to " + to; case "ending" -> "ending " + from + " to " + to; default -> "all POs"; };
        return new ReportResult("Purchase orders" + ("line".equals(groupBy) ? " by line" : ""), what + projectText(req),
                cols, rows, totals(cols, rows), List.of("People and open vacancies are as of today; the run rate is the sum of the monthly unit prices of the people on it now."));
    }

    private static Map<String, Object> poRow(PurchaseOrder po, long months, Long daysToEnd, LocalDate today) {
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("poNumber", po.getPoNumber()); r.put("project", po.getProject().getName()); r.put("status", po.displayStatus(today));
        r.put("startDate", po.getStartDate()); r.put("endDate", po.getEndDate()); r.put("months", months);
        r.put("currency", po.getCurrency()); r.put("daysToEnd", daysToEnd);
        return r;
    }

    // ================================================================== billing

    private List<Column> billingColumns(String groupBy) {
        return List.of(new Column("key", groupLabel(groupBy), "text", false), new Column("currency", "Currency", "text", false),
                new Column("invoices", "Invoices", "int", true), new Column("amount", "Invoiced amount", "money", true));
    }

    private ReportResult billing(LocalDate from, LocalDate to, ReportRequest req) {
        if (!Access.can(Permission.SEE_INVOICES)) throw ApiException.rule("Invoices are hidden by your role.");
        String groupBy = req.groupBy() == null ? "month" : req.groupBy();
        Map<Long, String> projectNames = projects.findAll().stream().collect(Collectors.toMap(Project::getId, Project::getName));
        Map<String, Map<String, Object>> groups = new TreeMap<>();
        YearMonth a = YearMonth.from(from), b = YearMonth.from(to);
        if ("month".equals(groupBy))   // every month shows, even without invoices
            for (YearMonth m = a; !m.isAfter(b); m = m.plusMonths(1)) groups.put(m + "|", null);
        Set<Long> scope = scope(req);
        for (Invoice inv : invoices.findAll()) {
            YearMonth m = YearMonth.of(inv.getBillingYear(), inv.getBillingMonth());
            if (m.isBefore(a) || m.isAfter(b)) continue;
            if (scope != null && !scope.contains(inv.getProjectId())) continue;
            String key = switch (groupBy) {
                case "project" -> projectNames.getOrDefault(inv.getProjectId(), "(none)");
                case "po" -> inv.getPoNumber() == null ? "(several)" : inv.getPoNumber();
                default -> m.toString();
            };
            String k = key + "|" + inv.getCurrency();
            groups.remove(key + "|");   // a month with invoices doesn't need its empty placeholder
            Map<String, Object> r = groups.computeIfAbsent(k, x -> {
                Map<String, Object> n = new LinkedHashMap<>();
                n.put("key", key); n.put("currency", inv.getCurrency()); n.put("invoices", 0); n.put("amount", BigDecimal.ZERO);
                return n;
            });
            r.put("invoices", (int) r.get("invoices") + 1);
            r.put("amount", ((BigDecimal) r.get("amount")).add(inv.getTotalAmount()));
        }
        List<Map<String, Object>> rows = new ArrayList<>();
        groups.forEach((k, r) -> {
            if (r != null) rows.add(r);
            else { Map<String, Object> n = new LinkedHashMap<>(); n.put("key", k.substring(0, k.length() - 1)); n.put("currency", null); n.put("invoices", 0); n.put("amount", BigDecimal.ZERO); rows.add(n); }
        });
        List<Column> cols = billingColumns(groupBy);
        return new ReportResult("Invoiced amounts by " + groupLabel(groupBy).toLowerCase(Locale.ROOT), period(from, to, req), cols, rows,
                totals(cols, rows), List.of("Issued invoices, by billing month. Amounts in different currencies are listed separately."));
    }

    // ================================================================== Excel

    /**
     * An organized workbook: title, period and highlights on top, a coloured header that repeats when printed, then the
     * rows. Outline reports (projects &gt; POs &gt; lines &gt; people) are indented and grouped, so each project or PO folds
     * open and shut with Excel's +/- buttons; flat reports get filter buttons on the header. Totals and notes follow.
     */
    public byte[] excel(ReportResult r) {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sh = wb.createSheet("Report");
            Styles st = new Styles(wb);
            List<Column> cols = r.columns();
            int width = Math.max(1, cols.size());
            boolean outline = "outline".equals(r.layout());
            int n = 0;

            Cell t = sh.createRow(n++).createCell(0); t.setCellValue(r.title()); t.setCellStyle(st.title);
            if (r.subtitle() != null) { Cell s = sh.createRow(n++).createCell(0); s.setCellValue(r.subtitle()); s.setCellStyle(st.grey); }
            Cell g = sh.createRow(n++).createCell(0);
            g.setCellValue("Generated " + java.time.LocalDateTime.now().format(java.time.format.DateTimeFormatter.ofPattern("dd MMM yyyy HH:mm", Locale.ENGLISH)));
            g.setCellStyle(st.grey);
            if (r.highlights() != null && !r.highlights().isEmpty()) {
                n++;
                Row labels = sh.createRow(n++), values = sh.createRow(n++), subs = sh.createRow(n++);
                for (int i = 0; i < r.highlights().size(); i++) {
                    Highlight hl = r.highlights().get(i);
                    cell(labels, i, hl.label(), st.kpiLabel); cell(values, i, hl.value(), st.kpiValue); cell(subs, i, hl.sub(), st.kpiSub);
                }
            }
            n++;
            int headerRow = n;
            Row h = sh.createRow(n++);
            h.setHeightInPoints(30);
            for (int i = 0; i < cols.size(); i++) cell(h, i, cols.get(i).label(), numeric(cols.get(i)) ? st.headRight : st.head);
            int first = n;
            List<Integer> levels = new ArrayList<>();
            for (Map<String, Object> row : r.rows()) {
                int level = row.get("_level") instanceof Number num ? num.intValue() : -1;
                levels.add(level);
                write(sh.createRow(n++), cols, row, st, level);
            }
            int last = n - 1;
            if (r.totals() != null && !r.totals().isEmpty() && !r.rows().isEmpty()) {
                Map<String, Object> tot = new HashMap<>(r.totals());
                tot.putIfAbsent(cols.get(0).key(), "Total");
                write(sh.createRow(n++), cols, tot, st, Styles.TOTAL);
            }
            if (!r.rows().isEmpty() && outline) {
                // each project / PO / line folds open and shut over the rows under it (summary row above its details)
                sh.setRowSumsBelow(false);
                for (int i = 0; i < levels.size(); i++) {
                    int j = i + 1;
                    while (j < levels.size() && levels.get(j) > levels.get(i)) j++;
                    if (j > i + 1) sh.groupRow(first + i + 1, first + j - 1);
                }
            } else if (!r.rows().isEmpty()) {
                sh.setAutoFilter(new org.apache.poi.ss.util.CellRangeAddress(headerRow, last, 0, width - 1));
            }
            n++;
            for (String note : r.notes()) { Cell c = sh.createRow(n++).createCell(0); c.setCellValue(note); c.setCellStyle(st.note); }

            for (int i = 0; i < width; i++) {
                sh.autoSizeColumn(i);
                int w = sh.getColumnWidth(i);
                sh.setColumnWidth(i, Math.max(10 * 256, Math.min(w + 512, (i == 0 && outline ? 60 : 45) * 256)));
            }
            sh.createFreezePane(outline ? 1 : 0, headerRow + 1);
            sh.setRepeatingRows(new org.apache.poi.ss.util.CellRangeAddress(headerRow, headerRow, -1, -1));
            PrintSetup ps = sh.getPrintSetup();
            ps.setLandscape(true);
            ps.setPaperSize(PrintSetup.A4_PAPERSIZE);
            ps.setFitWidth((short) 1); ps.setFitHeight((short) 0);
            sh.setFitToPage(true);
            sh.setAutobreaks(true);
            sh.getFooter().setLeft(r.title());
            sh.getFooter().setRight("Page &P of &N");
            wb.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new IllegalStateException("Could not build the Excel file", e);
        }
    }

    private static boolean numeric(Column c) { return List.of("money", "int", "num", "pct").contains(c.type()); }

    private static void cell(Row row, int i, String v, CellStyle s) {
        Cell c = row.createCell(i);
        if (v != null) c.setCellValue(v);
        c.setCellStyle(s);
    }

    /** One row: level 0-3 for outline rows (project, PO, line, person), -1 for a plain row, {@link Styles#TOTAL} for the totals. */
    private static void write(Row row, List<Column> cols, Map<String, Object> values, Styles st, int level) {
        for (int i = 0; i < cols.size(); i++) {
            Column col = cols.get(i);
            Object v = values.get(col.key());
            Cell c = row.createCell(i);
            String kind;
            if (v instanceof BigDecimal b) { c.setCellValue(b.doubleValue()); kind = "pct".equals(col.type()) ? "pct" : "num".equals(col.type()) ? "num" : "money"; }
            else if (v instanceof Number num) { c.setCellValue(num.doubleValue()); kind = "pct".equals(col.type()) ? "pct" : "int"; }
            else if (v instanceof LocalDate d) { c.setCellValue(d); kind = "date"; }
            else { if (v != null) c.setCellValue(v.toString()); kind = numeric(col) ? "int" : "text"; }
            c.setCellStyle(st.get(kind, level, i == 0 && level >= 0 && level != Styles.TOTAL ? level : 0));
        }
    }

    /** The workbook's cell styles, made once and shared (Excel limits how many a file may hold). */
    private static final class Styles {
        static final int TOTAL = 9;
        final XSSFWorkbook wb;
        final CellStyle title, grey, note, head, headRight, kpiLabel, kpiValue, kpiSub;
        final Map<String, CellStyle> cache = new HashMap<>();
        final DataFormat fmt;
        final Font bold, boldNavy, white, normal, muted;

        Styles(XSSFWorkbook wb) {
            this.wb = wb;
            fmt = wb.createDataFormat();
            bold = font(true, null, 10); boldNavy = font(true, new byte[]{0x0A, 0x22, 0x40}, 10); white = font(true, new byte[]{(byte) 255, (byte) 255, (byte) 255}, 10);
            normal = font(false, null, 10); muted = font(false, new byte[]{0x47, 0x55, 0x69}, 10);
            title = wb.createCellStyle(); title.setFont(font(true, new byte[]{0x0A, 0x22, 0x40}, 16));
            grey = wb.createCellStyle(); grey.setFont(font(false, new byte[]{0x64, 0x74, (byte) 0x8B}, 10));
            note = wb.createCellStyle(); Font it = font(false, new byte[]{0x64, 0x74, (byte) 0x8B}, 9); it.setItalic(true); note.setFont(it);
            head = fill(new byte[]{0x0A, 0x22, 0x40}); head.setFont(white); head.setWrapText(true); head.setVerticalAlignment(VerticalAlignment.CENTER);
            headRight = wb.createCellStyle(); headRight.cloneStyleFrom(head); headRight.setAlignment(HorizontalAlignment.RIGHT);
            kpiLabel = fill(new byte[]{(byte) 0xF1, (byte) 0xF5, (byte) 0xF9}); kpiLabel.setFont(font(true, new byte[]{0x00, (byte) 0xA3, (byte) 0xE0}, 8));
            kpiValue = fill(new byte[]{(byte) 0xF1, (byte) 0xF5, (byte) 0xF9}); kpiValue.setFont(font(true, new byte[]{0x0A, 0x22, 0x40}, 14));
            kpiSub = fill(new byte[]{(byte) 0xF1, (byte) 0xF5, (byte) 0xF9}); kpiSub.setFont(font(false, new byte[]{0x64, 0x74, (byte) 0x8B}, 8));
        }

        Font font(boolean b, byte[] rgb, int size) {
            org.apache.poi.xssf.usermodel.XSSFFont f = wb.createFont();
            f.setBold(b); f.setFontHeightInPoints((short) size);
            if (rgb != null) f.setColor(new org.apache.poi.xssf.usermodel.XSSFColor(rgb, null));
            return f;
        }

        org.apache.poi.xssf.usermodel.XSSFCellStyle fill(byte[] rgb) {
            org.apache.poi.xssf.usermodel.XSSFCellStyle s = wb.createCellStyle();
            s.setFillForegroundColor(new org.apache.poi.xssf.usermodel.XSSFColor(rgb, null));
            s.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            return s;
        }

        /** kind: text | money | int | num | pct | date; level: -1 plain, 0-3 outline, TOTAL; indent: first column's indent. */
        CellStyle get(String kind, int level, int indent) {
            return cache.computeIfAbsent(kind + "|" + level + "|" + indent, k -> {
                org.apache.poi.xssf.usermodel.XSSFCellStyle s = switch (level) {
                    case 0 -> fill(new byte[]{(byte) 0xDB, (byte) 0xEA, (byte) 0xFE});   // project
                    case 1 -> fill(new byte[]{(byte) 0xF1, (byte) 0xF5, (byte) 0xF9});   // PO
                    case TOTAL -> fill(new byte[]{(byte) 0xE2, (byte) 0xE8, (byte) 0xF0});
                    default -> wb.createCellStyle();
                };
                s.setFont(level == 0 || level == TOTAL ? boldNavy : level == 1 ? bold : level == 3 ? muted : normal);
                s.setVerticalAlignment(VerticalAlignment.TOP);
                s.setBorderBottom(BorderStyle.THIN);
                s.setBottomBorderColor(new org.apache.poi.xssf.usermodel.XSSFColor(new byte[]{(byte) 0xE2, (byte) 0xE8, (byte) 0xF0}, null));
                if (level == TOTAL) { s.setBorderTop(BorderStyle.MEDIUM); s.setTopBorderColor(new org.apache.poi.xssf.usermodel.XSSFColor(new byte[]{0x0A, 0x22, 0x40}, null)); }
                switch (kind) {
                    case "money" -> s.setDataFormat(fmt.getFormat("#,##0.00"));
                    case "int" -> s.setDataFormat(fmt.getFormat("#,##0"));
                    case "pct" -> s.setDataFormat(fmt.getFormat("0.0\"%\""));
                    case "date" -> { s.setDataFormat(fmt.getFormat("dd mmm yyyy")); s.setAlignment(HorizontalAlignment.LEFT); }
                    default -> { }
                }
                if ("text".equals(kind)) s.setWrapText(false);
                if (indent > 0) s.setIndention((short) (indent * 2));
                return s;
            });
        }
    }

    // ================================================================== shared

    static final String NO_PO = "No PO yet", PO_ENDED = "PO ended", NOT_INVOICED = "Nothing of theirs is invoiced until a PO covers it.";

    /** Where someone works on a day: a PO line, or a position without a PO. state: null on a running PO, else NO_PO or PO_ENDED. */
    private record Place(Project project, String poNumber, String lineNumber, BigDecimal price, String currency, String state) {
        static Place on(PoAssignment a, String state) {
            if (a == null) return null;
            PurchaseOrder po = a.getLineItem().getPurchaseOrder();
            return new Place(a.effectiveProject(), po.getPoNumber(), a.getLineItem().getLineNumber(), a.getMonthlyRate(), po.getCurrency(), state);
        }
        static Place held(WaitingForPoService.Stay s) { return new Place(s.project(), null, null, s.price(), s.currency(), NO_PO); }
    }

    /** Everything a report needs, read once. */
    private Data load() {
        Map<Long, List<PoAssignment>> byEmployee = new HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails()) byEmployee.computeIfAbsent(a.getEmployee().getId(), k -> new ArrayList<>()).add(a);
        byEmployee.values().forEach(l -> l.sort(Comparator.comparing(PoAssignment::getStartDate)));
        Map<Long, List<SalaryChange>> applied = new HashMap<>();
        for (SalaryChange c : salaryChanges.findAll())
            if (c.getStatus() == SalaryChange.Status.APPLIED && c.getOldSalary() != null)
                applied.computeIfAbsent(c.getEmployee().getId(), k -> new ArrayList<>()).add(c);
        applied.values().forEach(l -> l.sort(Comparator.comparing(SalaryChange::getEffectiveDate)));
        List<WaitingForPoService.Stay> stays = waitingForPo.stays();
        return new Data(employees.findAll(), byEmployee, applied,
                stays.stream().filter(s -> s.ended() == null).collect(Collectors.groupingBy(s -> s.employee().getId())),
                stays.stream().filter(s -> s.ended() != null).collect(Collectors.toMap(s -> s.ended().getId(), s -> s, (x, y) -> x)));
    }

    private record Data(List<Employee> employees, Map<Long, List<PoAssignment>> byEmployee, Map<Long, List<SalaryChange>> applied,
                        /* by employee: time on a position without a PO; by allocation: time on a PO after it ended */
                        Map<Long, List<WaitingForPoService.Stay>> held, Map<Long, WaitingForPoService.Stay> ended) {
        Place placeAt(Employee e, LocalDate d) {
            PoAssignment a = assignmentAt(e, d);
            if (a != null) return Place.on(a, ended.containsKey(a.getId()) && ended.get(a.getId()).covers(d) ? PO_ENDED : null);
            return held.getOrDefault(e.getId(), List.of()).stream().filter(s -> s.covers(d)).findFirst().map(Place::held).orElse(null);
        }
        Place firstPlace(Employee e) {
            PoAssignment a = firstAssignment(e);
            return a != null ? Place.on(a, null) : held.getOrDefault(e.getId(), List.of()).stream().findFirst().map(Place::held).orElse(null);
        }
        PoAssignment assignmentAt(Employee e, LocalDate d) {
            PoAssignment hit = null;
            for (PoAssignment a : byEmployee.getOrDefault(e.getId(), List.of()))
                if (!a.getStartDate().isAfter(d) && (a.getEndDate() == null || !a.getEndDate().isBefore(d))) hit = a;
            return hit;
        }
        PoAssignment firstAssignment(Employee e) {
            List<PoAssignment> l = byEmployee.getOrDefault(e.getId(), List.of());
            return l.isEmpty() ? null : l.get(0);
        }
        PoAssignment lastAssignment(Employee e) {
            List<PoAssignment> l = byEmployee.getOrDefault(e.getId(), List.of());
            return l.isEmpty() ? null : l.get(l.size() - 1);
        }
        /** The salary in force on {@code d}: the old salary of the first increase applied after that day, else the current one. */
        BigDecimal salaryAt(Employee e, LocalDate d) {
            for (SalaryChange c : applied.getOrDefault(e.getId(), List.of())) if (c.getEffectiveDate().isAfter(d)) return c.getOldSalary();
            return e.getMonthlySalary();
        }
    }

    /** Joined between the two days. Someone who dropped the offer never joined, so they are not a hire. */
    private static boolean hiredIn(Employee e, LocalDate from, LocalDate to) { return !e.isDropped() && between(e.getHireDate(), from, to); }

    /** Working on that day. Someone who dropped the offer keeps the hire date they never started on, so they never count. */
    private static boolean active(Employee e, LocalDate d) {
        return !e.isDropped() && e.getHireDate() != null && !e.getHireDate().isAfter(d) && (e.getLastWorkingDay() == null || !e.getLastWorkingDay().isBefore(d));
    }

    private static boolean between(LocalDate d, LocalDate from, LocalDate to) { return d != null && !d.isBefore(from) && !d.isAfter(to); }

    /** The projects a report is limited to: the one picked, else every project of the client picked, else null (all). */
    private Set<Long> scope(ReportRequest req) {
        if (req.projectId() != null) return Set.of(req.projectId());
        if (req.clientId() == null) return null;
        return projects.findAll().stream().filter(p -> p.getClient() != null && req.clientId().equals(p.getClient().getId()))
                .map(Project::getId).collect(Collectors.toSet());
    }

    private static boolean inProject(Place p, Set<Long> scope) {
        return scope == null || (p != null && p.project() != null && scope.contains(p.project().getId()));
    }

    private String projectText(ReportRequest req) {
        if (req.projectId() != null) return ", project " + projects.findById(req.projectId()).map(Project::getName).orElse("?");
        if (req.clientId() != null) return ", client " + projects.findAll().stream().map(Project::getClient).filter(c -> c != null && req.clientId().equals(c.getId()))
                .map(com.poms.domain.Client::getName).findFirst().orElse("(no projects)");
        return "";
    }

    private String period(LocalDate from, LocalDate to, ReportRequest req) { return from + " to " + to + projectText(req); }

    private static BigDecimal money(BigDecimal v) { return v == null ? null : v.setScale(2, RoundingMode.HALF_UP); }

    private static Map<String, Object> totals(List<Column> cols, List<Map<String, Object>> rows) {
        Map<String, Object> t = new LinkedHashMap<>();
        for (Column c : cols) {
            if (!c.total()) continue;
            if ("money".equals(c.type())) t.put(c.key(), rows.stream().map(r -> (BigDecimal) r.get(c.key())).filter(Objects::nonNull).reduce(BigDecimal.ZERO, BigDecimal::add));
            else t.put(c.key(), rows.stream().map(r -> r.get(c.key())).filter(v -> v instanceof Number).mapToLong(v -> ((Number) v).longValue()).sum());
        }
        return t;
    }
}
