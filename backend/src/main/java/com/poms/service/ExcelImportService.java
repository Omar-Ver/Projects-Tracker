package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.web.dto.ImportDtos.*;
import org.apache.poi.ss.usermodel.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Imports the HR tracking sheet (one row per position: employee or vacancy) and replaces the projects,
 * POs, line items, employees, assignments, vacancies and issued invoices in the database.
 *
 * <p>Columns are matched by header name (order doesn't matter). One PO belongs to one project: the most
 * frequent "Project" value among its rows. Line items are PO + "Line No."; headcount is the number of
 * positions currently on the line. The sheet has no PO dates, so PO start = earliest start on the PO
 * and PO end = the date chosen in the import screen.
 */
@Service
public class ExcelImportService {

    /** Canonical column -> accepted header spellings (lower-case, letters and digits only). */
    private static final Map<String, List<String>> COLUMNS = new LinkedHashMap<>();
    static {
        COLUMNS.put("status", List.of("status"));
        COLUMNS.put("project", List.of("project", "projectname"));
        COLUMNS.put("hired", List.of("hireddate", "hiredate", "joiningdate", "startdate"));
        COLUMNS.put("hr", List.of("hrcode", "empid", "employeeid", "employeecode"));
        COLUMNS.put("full", List.of("fullname", "employeename", "name"));
        COLUMNS.put("short", List.of("shortname"));
        COLUMNS.put("phone", List.of("phonenumber", "phone", "mobile", "mobilenumber"));
        COLUMNS.put("email", List.of("emailaddress", "email"));
        COLUMNS.put("salary", List.of("expectedsalary", "currentsalary", "salary"));
        COLUMNS.put("notice", List.of("noticeperiod"));
        COLUMNS.put("budget", List.of("positionbudget", "budget"));
        COLUMNS.put("title", List.of("title", "jobtitle", "role", "position"));
        COLUMNS.put("team", List.of("team"));
        COLUMNS.put("recruiter", List.of("recruiter"));
        COLUMNS.put("replacing", List.of("replacing"));
        COLUMNS.put("reason", List.of("resignationreason"));
        COLUMNS.put("lwd", List.of("lastworkingday", "lwd"));
        COLUMNS.put("contractEnd", List.of("contractenddate", "contractend", "contractexpiry", "contractexpirydate", "renewaldate", "enddate"));
        COLUMNS.put("resignedOn", List.of("resignedon"));
        COLUMNS.put("comment", List.of("comment", "comments", "notes"));
        COLUMNS.put("prev", List.of("previouscurrent"));
        COLUMNS.put("lineItem", List.of("lineitem", "linedescription"));
        COLUMNS.put("po", List.of("po", "ponumber", "pono"));
        COLUMNS.put("lineNo", List.of("lineno", "linenumber", "line"));
        COLUMNS.put("price", List.of("unitprice", "unitpriceegp", "unitpriceusd", "monthlyrate", "rate"));
        COLUMNS.put("jid", List.of("jid", "jobid", "reqid"));
    }
    private static final List<String> REQUIRED = List.of("status", "po", "lineNo", "price", "title");
    private static final Pattern CURRENCY_IN_HEADER = Pattern.compile("\\(([A-Za-z]{3})\\)");

    enum Kind { ACTIVE, UPCOMING, RESIGNING, RESIGNED, VACANT, CANCELLED }

    /** One sheet row, already typed. */
    static final class Row {
        int n; String status, project, hr, full, shortName, phone, email, title, team, recruiter, replacing,
                reason, comment, notice, jid, lineItem, po, lineNo;
        BigDecimal salary, budget, price, prev;
        LocalDate hired, lwd, resignedOn, contractEnd;
        Kind kind;
        String name() { return full != null ? full : shortName; }
    }

    private final ProjectRepository projects;
    @org.springframework.beans.factory.annotation.Autowired
    private ClientService clientService;   // the sheet's client: found by name, or created
    private final PurchaseOrderRepository orders;
    private final PoLineItemRepository lineItems;
    private final EmployeeRepository employees;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final InvoiceRepository invoices;
    private final ClockService clock;
    private final AuditService audit;
    private final EmployeeRewardRepository rewards;
    private final SalaryChangeRepository salaryChanges;

    public ExcelImportService(ProjectRepository projects, PurchaseOrderRepository orders, PoLineItemRepository lineItems,
                              EmployeeRepository employees, PoAssignmentRepository assignments,
                              VacantPositionRepository vacancies, InvoiceRepository invoices,
                              ClockService clock, AuditService audit, EmployeeRewardRepository rewards,
                              SalaryChangeRepository salaryChanges) {
        this.rewards = rewards; this.salaryChanges = salaryChanges;
        this.projects = projects; this.orders = orders; this.lineItems = lineItems; this.employees = employees;
        this.assignments = assignments; this.vacancies = vacancies; this.invoices = invoices;
        this.clock = clock; this.audit = audit;
    }

    @Transactional
    public ImportReport run(InputStream in, String fileName, LocalDate poEndDate, String clientOverride, boolean apply) {
        LocalDate today = clock.today();
        if (poEndDate == null) poEndDate = today.withDayOfYear(1).plusYears(1).minusDays(1);
        List<ImportWarning> warnings = new ArrayList<>();

        // ------------------------------------------------------------ read the sheet
        Sheet sheet;
        int headerRow;
        Map<String, Integer> col = new LinkedHashMap<>();
        List<String> ignored = new ArrayList<>();
        String currency = "EGP";
        List<Row> rows = new ArrayList<>();
        int rowsRead = 0, skipped = 0;
        try (Workbook wb = WorkbookFactory.create(in)) {
            sheet = null; headerRow = -1;
            outer:
            for (Sheet s : wb) {
                for (int r = s.getFirstRowNum(); r <= Math.min(s.getLastRowNum(), s.getFirstRowNum() + 15); r++) {
                    org.apache.poi.ss.usermodel.Row row = s.getRow(r);
                    if (row == null) continue;
                    Set<String> keys = new HashSet<>();
                    for (Cell c : row) keys.add(key(text(c)));
                    if (keys.contains("status") && (keys.contains("po") || keys.contains("ponumber"))) {
                        sheet = s; headerRow = r; break outer;
                    }
                }
            }
            if (sheet == null)
                throw ApiException.rule("No sheet with a header row containing \"Status\" and \"PO\" was found in " + fileName + ".");
            for (Cell c : sheet.getRow(headerRow)) {
                String header = text(c);
                if (header == null) continue;
                String k = key(header);
                String canonical = COLUMNS.entrySet().stream()
                        .filter(e -> e.getValue().contains(k) || (e.getKey().equals("price") && k.startsWith("unitprice")))
                        .map(Map.Entry::getKey).findFirst().orElse(null);
                if (canonical != null && !col.containsKey(canonical)) {
                    col.put(canonical, c.getColumnIndex());
                    if (canonical.equals("price")) {
                        Matcher m = CURRENCY_IN_HEADER.matcher(header);
                        if (m.find()) currency = m.group(1).toUpperCase(Locale.ROOT);
                    }
                } else ignored.add(header);
            }
            List<String> missing = REQUIRED.stream().filter(r -> !col.containsKey(r)).toList();
            if (!col.containsKey("full") && !col.containsKey("short")) { missing = new ArrayList<>(missing); missing.add("full name"); }
            if (!missing.isEmpty())
                throw ApiException.rule("Missing column(s) in sheet \"" + sheet.getSheetName() + "\": " + String.join(", ", missing) + ".");

            for (int r = headerRow + 1; r <= sheet.getLastRowNum(); r++) {
                org.apache.poi.ss.usermodel.Row x = sheet.getRow(r);
                if (x == null) continue;
                Function<String, Cell> cell = k -> col.containsKey(k) ? x.getCell(col.get(k)) : null;
                Row row = new Row();
                row.n = r + 1;
                row.status = text(cell.apply("status"));
                row.project = text(cell.apply("project"));
                row.hr = code(cell.apply("hr"));
                row.full = text(cell.apply("full"));
                row.shortName = text(cell.apply("short"));
                row.phone = phone(cell.apply("phone"));
                row.email = text(cell.apply("email"));
                row.title = text(cell.apply("title"));
                row.team = text(cell.apply("team"));
                row.recruiter = text(cell.apply("recruiter"));
                row.replacing = text(cell.apply("replacing"));
                row.reason = text(cell.apply("reason"));
                row.comment = text(cell.apply("comment"));
                row.notice = code(cell.apply("notice"));
                row.jid = code(cell.apply("jid"));
                row.lineItem = text(cell.apply("lineItem"));
                row.po = code(cell.apply("po"));
                row.lineNo = code(cell.apply("lineNo"));
                row.salary = number(cell.apply("salary"));
                row.budget = number(cell.apply("budget"));
                row.price = number(cell.apply("price"));
                row.prev = number(cell.apply("prev"));
                row.hired = date(cell.apply("hired"));
                row.lwd = date(cell.apply("lwd"));
                row.contractEnd = date(cell.apply("contractEnd"));
                row.resignedOn = date(cell.apply("resignedOn"));
                if (row.status == null && row.name() == null && row.po == null && row.hr == null) continue; // empty row
                rowsRead++;
                row.kind = kind(row.status);
                if (row.kind == null) {
                    warnings.add(new ImportWarning(row.n, "Unknown status \"" + row.status + "\" - row skipped."));
                    skipped++;
                    continue;
                }
                if (row.email != null && !row.email.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
                    warnings.add(new ImportWarning(row.n, "Email \"" + row.email + "\" isn't valid - left empty."));
                    row.email = null;
                }
                rows.add(row);
            }
        } catch (IOException | RuntimeException ex) {
            if (ex instanceof ApiException a) throw a;
            throw ApiException.rule("Couldn't read " + fileName + " as an Excel workbook (.xlsx): " + ex.getMessage());
        }

        // ------------------------------------------------------------ PO -> project, line items
        Map<String, List<Row>> byPo = rows.stream().filter(r -> r.po != null)
                .collect(Collectors.groupingBy(r -> r.po, LinkedHashMap::new, Collectors.toList()));
        Map<String, String> poProject = new LinkedHashMap<>();
        byPo.forEach((po, list) -> poProject.put(po, mostFrequent(list.stream().map(r -> r.project).filter(Objects::nonNull).toList(), "Unassigned")));
        Set<String> projectNames = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        projectNames.addAll(poProject.values());
        rows.stream().filter(r -> r.project != null).forEach(r -> projectNames.add(r.project)); // incl. batches sharing a PO

        // line key = po + "#" + lineNo
        Map<String, List<Row>> byLine = new LinkedHashMap<>();
        for (Row r : rows) {
            if (r.po == null) continue;
            if (r.lineNo == null) {
                warnings.add(new ImportWarning(r.n, "PO " + r.po + " without a line number - put on line \"1\"."));
                r.lineNo = "1";
            }
            byLine.computeIfAbsent(r.po + "#" + r.lineNo, k -> new ArrayList<>()).add(r);
        }

        // ------------------------------------------------------------ employees: duplicates and IDs
        Map<String, Row> byCode = new LinkedHashMap<>();
        Set<String> emails = new HashSet<>(), phones = new HashSet<>();
        Map<Row, String> codeOf = new IdentityHashMap<>();
        for (Row r : rows) {
            if (r.kind == Kind.VACANT || r.kind == Kind.CANCELLED) continue;
            if (r.name() == null) {
                warnings.add(new ImportWarning(r.n, "Employee row without a name - skipped."));
                r.kind = null; skipped++; continue;
            }
            if (r.title == null) r.title = "Not specified";
            if (r.hired == null) {
                if (r.kind == Kind.UPCOMING || r.kind == Kind.ACTIVE) {
                    warnings.add(new ImportWarning(r.n, r.name() + " has no hired date - imported as an open vacancy instead."));
                    r.comment = join("; ", "Candidate: " + r.name() + " (" + r.status + ")", r.comment);
                    r.kind = Kind.VACANT;
                    continue;
                }
                r.hired = r.resignedOn != null ? r.resignedOn : r.lwd;
                if (r.hired == null) {
                    warnings.add(new ImportWarning(r.n, r.name() + " has no hired date or leaving date - skipped."));
                    r.kind = null; skipped++; continue;
                }
                warnings.add(new ImportWarning(r.n, r.name() + " has no hired date - used " + r.hired + "."));
            }
            String code = r.hr != null ? r.hr.toUpperCase(Locale.ROOT)
                    : "NEW-" + (r.jid != null ? r.jid : "R" + r.n);
            if (!code.matches("^[A-Z0-9][A-Z0-9_-]{1,29}$")) code = "NEW-R" + r.n;
            if (byCode.containsKey(code)) {
                warnings.add(new ImportWarning(r.n, "HR code " + code + " already used on row " + byCode.get(code).n + " - row skipped."));
                r.kind = null; skipped++; continue;
            }
            if (r.hr == null)
                warnings.add(new ImportWarning(r.n, r.name() + " has no HR code - given temporary ID " + code + " (edit it once HR assigns one)."));
            byCode.put(code, r);
            codeOf.put(r, code);
            if (r.email != null && !emails.add(Normalizer.email(r.email))) {
                warnings.add(new ImportWarning(r.n, "Email " + r.email + " is used by another employee - left empty for " + r.name() + "."));
                r.email = null;
            }
            if (r.phone != null && !phones.add(Normalizer.phone(r.phone))) {
                warnings.add(new ImportWarning(r.n, "Phone " + r.phone + " is used by another employee - left empty for " + r.name() + "."));
                r.phone = null;
            }
            // Contradiction: still "Joined" / "Promoted" but a last working day is filled in. Keep them working (the status
            // wins, so nobody stops being billed silently), but flag it: a past date means they may have left already.
            if ((r.kind == Kind.ACTIVE || r.kind == Kind.UPCOMING) && r.lwd != null) {
                warnings.add(new ImportWarning(r.n, r.name() + " has status \"" + r.status + "\" but a last working day of " + r.lwd
                        + (r.lwd.isBefore(today) ? " (already passed)" : "") + " - imported as still working and billed every month."
                        + " If they left, set that last working day in the app; if the date is a mistake, clear it in the sheet."));
                r.lwd = null;
            }
            if (r.kind == Kind.RESIGNING && r.lwd == null) {
                warnings.add(new ImportWarning(r.n, r.name() + " is Resigning but has no last working day - kept as Hired; set the LWD in the app."));
                r.kind = Kind.ACTIVE;
            }
            if (r.kind == Kind.RESIGNED && r.lwd == null) {
                r.lwd = r.resignedOn != null ? r.resignedOn : r.hired;
                warnings.add(new ImportWarning(r.n, r.name() + " is Resigned without a last working day - used " + r.lwd + "."));
            }
            if (r.lwd != null && r.lwd.isBefore(r.hired)) {
                warnings.add(new ImportWarning(r.n, r.name() + ": last working day is before the hired date - used the hired date."));
                r.lwd = r.hired;
            }
            if (r.kind == Kind.RESIGNING && r.lwd.isBefore(today)) r.kind = Kind.RESIGNED; // the daily job would do the same
            if (r.po == null && r.kind != Kind.RESIGNED)
                warnings.add(new ImportWarning(r.n, r.name() + " has no PO / line in the sheet - imported without a PO; use Re-allocate to assign one."));
        }
        rows.removeIf(r -> r.kind == null);
        for (Row r : rows) {
            if ((r.kind == Kind.VACANT || r.kind == Kind.CANCELLED) && r.po == null) {
                if (r.project == null) {
                    warnings.add(new ImportWarning(r.n, "Vacancy \"" + Objects.requireNonNullElse(r.title, "?")
                            + "\" has no project and no PO / line - not imported."));
                    skipped++;
                } else if (r.kind == Kind.VACANT) {
                    warnings.add(new ImportWarning(r.n, "Vacancy \"" + Objects.requireNonNullElse(r.title, "?") + "\" (" + r.project
                            + ") has no PO / line - imported as \"PO missing\"; assign its PO once it arrives."));
                }
            }
        }
        rows.removeIf(r -> (r.kind == Kind.VACANT || r.kind == Kind.CANCELLED) && r.po == null && r.project == null);
        byLine.values().forEach(l -> l.removeIf(r -> !rows.contains(r)));
        byPo.values().forEach(l -> l.removeIf(r -> !rows.contains(r)));

        // ------------------------------------------------------------ plan line items
        record LinePlan(String po, String lineNo, String description, BigDecimal rate, int headcount) {}
        Map<String, LinePlan> linePlans = new LinkedHashMap<>();
        Map<Row, Row> replaces = new IdentityHashMap<>(); // replacement row -> resigning/resigned row on the same line
        for (var e : byLine.entrySet()) {
            List<Row> list = e.getValue();
            if (list.isEmpty()) continue;
            Row first = list.get(0);
            // the line item price = the highest unit price on the line (some people may be billed less)
            BigDecimal rate = list.stream().map(r -> r.price).filter(Objects::nonNull).max(Comparator.naturalOrder()).orElse(null);
            if (rate == null) {
                rate = BigDecimal.ZERO;
                warnings.add(new ImportWarning(first.n, "PO " + first.po + " line " + first.lineNo + " has no unit price - set to 0."));
            }
            if (list.stream().map(r -> r.price).filter(Objects::nonNull).distinct().count() > 1)
                warnings.add(new ImportWarning(first.n, "PO " + first.po + " line " + first.lineNo + " has different unit prices - line rate (and budget) use the highest, "
                        + rate.toPlainString() + "; each person is billed at their own price."));
            String desc = list.stream().map(r -> r.lineItem).filter(Objects::nonNull).findFirst()
                    .orElse(Objects.requireNonNullElse(first.title, "Line " + first.lineNo));
            // match "Replacing" to a leaver on the same line
            for (Row r : list) {
                if (r.replacing == null || r.kind == Kind.RESIGNED || r.kind == Kind.RESIGNING) continue;
                String needle = r.replacing.toLowerCase(Locale.ROOT);
                list.stream().filter(o -> o != r && (o.kind == Kind.RESIGNING || o.kind == Kind.RESIGNED))
                        .filter(o -> nameMatches(o, needle)).findFirst().ifPresent(o -> replaces.put(r, o));
            }
            long occupying = list.stream().filter(r -> r.kind == Kind.ACTIVE || r.kind == Kind.UPCOMING
                    || r.kind == Kind.RESIGNING || r.kind == Kind.VACANT).count();
            long takingOverResigning = list.stream().filter(r -> replaces.containsKey(r) && replaces.get(r).kind == Kind.RESIGNING).count();
            int headcount = (int) Math.max(1, occupying - takingOverResigning);
            linePlans.put(e.getKey(), new LinePlan(first.po, first.lineNo, trim(desc, 255), rate, headcount));
        }

        // ------------------------------------------------------------ PO dates
        Map<String, LocalDate> poStart = new LinkedHashMap<>();
        for (var e : byPo.entrySet()) {
            LocalDate start = e.getValue().stream()
                    .filter(r -> r.kind != Kind.VACANT && r.kind != Kind.CANCELLED && r.hired != null)
                    .map(r -> r.hired).min(Comparator.naturalOrder()).orElse(today.withDayOfMonth(1));
            if (start.isAfter(poEndDate)) {
                warnings.add(new ImportWarning(0, "PO " + e.getKey() + " starts after the chosen PO end date - end set to " + start.plusYears(1).minusDays(1) + "."));
            }
            poStart.put(e.getKey(), start);
        }

        String clientName = clientOverride != null && !clientOverride.isBlank() ? clientOverride.trim() : sheet.getSheetName();

        // ------------------------------------------------------------ report
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("projects", projectNames.size());
        counts.put("purchaseOrders", byPo.size());
        counts.put("lineItems", linePlans.size());
        for (Kind k : Kind.values()) counts.put(k.name().toLowerCase(Locale.ROOT), (int) rows.stream().filter(r -> r.kind == k).count());
        Map<String, Long> existing = new LinkedHashMap<>();
        existing.put("projects", projects.count());
        existing.put("purchaseOrders", orders.count());
        existing.put("employees", employees.count());
        existing.put("vacancies", vacancies.count());
        existing.put("invoices", invoices.count());
        existing.put("rewards", rewards.count());

        final LocalDate end = poEndDate;
        List<ImportPo> poList = byPo.keySet().stream().map(po -> {
            List<LinePlan> lines = linePlans.values().stream().filter(l -> l.po().equals(po)).toList();
            List<Row> list = byPo.get(po);
            BigDecimal monthly = lines.stream().map(l -> l.rate().multiply(BigDecimal.valueOf(l.headcount()))).reduce(BigDecimal.ZERO, BigDecimal::add);
            LocalDate s = poStart.get(po);
            return new ImportPo(po, poProject.get(po), s, s.isAfter(end) ? s.plusYears(1).minusDays(1) : end, lines.size(),
                    lines.stream().mapToInt(LinePlan::headcount).sum(),
                    list.stream().filter(r -> r.kind == Kind.ACTIVE || r.kind == Kind.UPCOMING || r.kind == Kind.RESIGNING).count(),
                    list.stream().filter(r -> r.kind == Kind.VACANT).count(), monthly);
        }).toList();

        if (!apply)
            return new ImportReport(false, sheet.getSheetName(), clientName, currency, rowsRead, skipped, counts, existing,
                    poList, new ArrayList<>(col.keySet()), ignored, warnings);

        // ------------------------------------------------------------ replace the data
        invoices.deleteAll();
        invoices.flush();
        rewards.deleteAllInBatch();
        salaryChanges.deleteAllInBatch();
        vacancies.deleteAllInBatch();
        assignments.deleteAllInBatch();
        employees.deleteAllInBatch();
        lineItems.deleteAllInBatch();
        orders.deleteAllInBatch();
        projects.deleteAllInBatch();

        Map<String, Project> projectByName = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        for (String name : projectNames) {
            boolean ownsPo = poProject.values().stream().anyMatch(name::equalsIgnoreCase);
            String sharedPos = rows.stream().filter(r -> r.po != null && name.equalsIgnoreCase(r.project) && !name.equalsIgnoreCase(poProject.get(r.po)))
                    .map(r -> r.po).distinct().sorted().collect(Collectors.joining(", "));
            String desc = "Imported from " + fileName + (ownsPo ? "" : sharedPos.isEmpty() ? " - no PO in the sheet yet" : "")
                    + (sharedPos.isEmpty() ? "" : (ownsPo ? "; also" : " -") + " people on PO " + sharedPos);
            Project created = projects.save(new Project(trim(name, 150), null, trim(desc, 1000)));
            created.setClient(clientService.resolve(null, trim(clientName, 150)));
            projectByName.put(name, created);
        }
        Map<String, PoLineItem> lineByKey = new HashMap<>();
        for (ImportPo p : poList) {
            PurchaseOrder po = new PurchaseOrder(p.poNumber(), projectByName.get(p.projectName()), p.startDate(), p.endDate(), currency);
            // Budget estimate (the sheet has none): unit price x headcount x months in the PO period.
            long months = Math.max(1, java.time.temporal.ChronoUnit.MONTHS.between(p.startDate().withDayOfMonth(1), p.endDate().withDayOfMonth(1)) + 1);
            for (var e : linePlans.entrySet()) {
                LinePlan l = e.getValue();
                if (!l.po().equals(p.poNumber())) continue;
                BigDecimal allocated = l.rate().multiply(BigDecimal.valueOf(l.headcount() * months)).setScale(2, RoundingMode.HALF_UP);
                PoLineItem li = new PoLineItem(trim(l.lineNo(), 20), l.description(), l.rate(), BigDecimal.valueOf(l.headcount()), allocated);
                po.addLineItem(li);
                lineByKey.put(e.getKey(), li);
            }
            orders.save(po);
        }
        orders.flush();

        Map<Row, Employee> saved = new IdentityHashMap<>();
        for (Row r : rows) {
            if (!codeOf.containsKey(r)) continue;
            Employee e = new Employee(codeOf.get(r));
            e.setSystemEmployeeId(r.hr == null);   // placeholder NEW-… code: the real HR code is needed once they join
            e.setFullName(trim(r.name(), 150));
            e.setShortName(r.full != null ? trim(r.shortName, 100) : null);
            e.setEmail(r.email == null ? null : trim(r.email, 255));
            e.setEmailNormalized(r.email == null ? null : trim(Normalizer.email(r.email), 255));
            e.setPhone(r.phone);
            e.setPhoneNormalized(r.phone == null ? null : Normalizer.phone(r.phone));
            e.setRole(trim(r.title, 255));
            e.setHireDate(r.hired);
            e.setMonthlySalary(r.salary);
            e.setPositionBudget(r.budget);
            if (com.poms.security.Access.can(com.poms.domain.Permission.TEAMS)) e.setTeam(trim(r.team, 100));   // the team is its own permission
            e.setRecruiter(trim(r.recruiter, 100));
            e.setNoticePeriod(trim(r.notice, 30));
            e.setResignationReason(trim(r.reason, 500));
            e.setResignedOn(r.resignedOn);
            e.setStatus(switch (r.kind) {
                case RESIGNING -> EmployeeStatus.RESIGNING;
                case RESIGNED -> EmployeeStatus.RESIGNED;
                default -> EmployeeStatus.HIRED;
            });
            if (r.kind == Kind.RESIGNING || r.kind == Kind.RESIGNED) e.setLastWorkingDay(r.lwd);
            if (r.contractEnd != null) e.setContractEndDate(r.contractEnd);
            else if (e.getContractEndDate() == null && e.getStatus() != EmployeeStatus.RESIGNED)
                e.setContractEndDate(EmployeeService.defaultContractEnd(e.getHireDate(), today));   // yearly from the hire date
            String poProj = r.po == null ? null : poProject.get(r.po);
            e.setNotes(trim(join("\n",
                    r.comment,
                    r.replacing == null ? null : "Replacing: " + r.replacing,
                    r.prev == null ? null : "Previous/current salary (sheet): " + r.prev.toPlainString(),
                    r.jid == null ? null : "J-ID: " + r.jid,
                    r.kind == Kind.UPCOMING ? "Status in sheet: " + r.status + " (joining on " + r.hired + ")" : null), 2000));
            employees.save(e);
            saved.put(r, e);
        }
        employees.flush();

        int assignmentCount = 0;
        for (Row r : rows) {
            Employee e = saved.get(r);
            if (e == null || r.po == null) continue;
            PoLineItem li = lineByKey.get(r.po + "#" + r.lineNo);
            BigDecimal rate = r.price != null ? r.price : li.getMonthlyRate();
            // joined in the month before the PO starts: keep the real start (billed on this PO); earlier: the PO start
            LocalDate start = ProRata.billingStart(r.hired, li.getPurchaseOrder().getStartDate());
            PoAssignment a = new PoAssignment(e, li, start, rate);
            if (r.project != null && !r.project.equalsIgnoreCase(poProject.get(r.po))) a.setProject(projectByName.get(r.project));
            if (r.kind == Kind.RESIGNED) a.close(r.lwd.isBefore(start) ? start : r.lwd, "RESIGNED");
            assignments.save(a);
            assignmentCount++;
        }

        for (Row r : rows) {
            if (r.kind != Kind.VACANT && r.kind != Kind.CANCELLED) continue;
            PoLineItem li = lineByKey.get(r.po + "#" + r.lineNo);
            Row leaver = replaces.get(r);
            if (leaver == null && r.replacing != null) {
                String needle = r.replacing.toLowerCase(Locale.ROOT);
                leaver = rows.stream().filter(o -> saved.containsKey(o) && (o.kind == Kind.RESIGNING || o.kind == Kind.RESIGNED))
                        .filter(o -> nameMatches(o, needle)).findFirst().orElse(null);
            }
            Employee vacatedBy = leaver == null ? null : saved.get(leaver);
            // no PO in the sheet: the position is kept on its project as "PO missing"
            VacantPosition v = new VacantPosition(li, r.price != null ? r.price : li == null ? null : li.getMonthlyRate(),
                    trim(Objects.requireNonNullElse(r.title, li == null ? "Open position" : li.getDescription()), 255), vacatedBy,
                    vacatedBy != null && vacatedBy.getLastWorkingDay() != null ? vacatedBy.getLastWorkingDay().plusDays(1) : null);
            v.setPositionBudget(r.budget);
            if (li == null || (r.project != null && !r.project.equalsIgnoreCase(poProject.get(r.po)))) v.setProject(projectByName.get(r.project));
            boolean candidate = r.hr != null || r.email != null || r.phone != null;
            v.setNotes(trim(join(" · ",
                    r.status != null && !r.status.equalsIgnoreCase("vacant") ? r.status : null,
                    candidate && r.name() != null ? "Candidate: " + r.name() : join(" · ", r.full, r.shortName),
                    r.comment,
                    r.replacing != null && vacatedBy == null ? "Replacing " + r.replacing : null,
                    r.jid == null ? null : "J-ID " + r.jid), 500));
            if (r.kind == Kind.CANCELLED) v.setStatus(VacancyStatus.CANCELLED);
            if (vacatedBy != null && r.kind == Kind.VACANT) vacatedBy.setReplacementRequested(true);
            vacancies.save(v);
        }

        audit.record("DATA_IMPORTED", "Settings", null, fileName,
                "Replaced all data from sheet \"" + sheet.getSheetName() + "\": " + projectNames.size() + " projects, " + byPo.size()
                        + " POs, " + linePlans.size() + " line items, " + saved.size() + " employees, " + assignmentCount + " PO assignments, "
                        + (counts.get("vacant") + counts.get("cancelled")) + " vacancies; " + warnings.size() + " warnings. "
                        + "Previously: " + existing);
        return new ImportReport(true, sheet.getSheetName(), clientName, currency, rowsRead, skipped, counts, existing,
                poList, new ArrayList<>(col.keySet()), ignored, warnings);
    }

    // ================================================================== helpers

    static Kind kind(String status) {
        if (status == null) return null;
        String s = status.trim().toLowerCase(Locale.ROOT);
        return switch (s) {
            case "joined", "promoted", "hired", "active", "working" -> Kind.ACTIVE;
            case "np", "notice period", "offer accepted", "accepted", "joining" -> Kind.UPCOMING;
            case "resigning" -> Kind.RESIGNING;
            case "resigned", "terminated", "left" -> Kind.RESIGNED;
            case "vacant", "open", "on hold", "offer hold", "hold" -> Kind.VACANT;
            case "closed", "cancelled", "canceled" -> Kind.CANCELLED;
            default -> null;
        };
    }

    private static boolean nameMatches(Row r, String needle) {
        return (r.full != null && (r.full.toLowerCase(Locale.ROOT).contains(needle) || needle.contains(r.full.toLowerCase(Locale.ROOT))))
                || (r.shortName != null && (r.shortName.toLowerCase(Locale.ROOT).contains(needle) || needle.contains(r.shortName.toLowerCase(Locale.ROOT))));
    }

    static String key(String header) {
        return header == null ? "" : header.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    private static Object raw(Cell c) {
        if (c == null) return null;
        CellType t = c.getCellType() == CellType.FORMULA ? c.getCachedFormulaResultType() : c.getCellType();
        return switch (t) {
            case STRING -> { String s = c.getStringCellValue().trim(); yield s.isEmpty() ? null : s; }
            case NUMERIC -> c.getNumericCellValue();
            case BOOLEAN -> c.getBooleanCellValue() ? "Yes" : "No";
            default -> null;
        };
    }

    static String text(Cell c) {
        Object v = raw(c);
        if (v instanceof Double d) return BigDecimal.valueOf(d).stripTrailingZeros().toPlainString();
        return v == null ? null : ((String) v).replaceAll("\\s+", " ").trim();
    }

    /** Codes such as HR code, PO or line number: 1947.0 -> "1947". */
    static String code(Cell c) { return text(c); }

    static BigDecimal number(Cell c) {
        Object v = raw(c);
        if (v instanceof Double d) return BigDecimal.valueOf(d).setScale(2, RoundingMode.HALF_UP);
        if (v instanceof String s) {
            String n = s.replaceAll("[^0-9.]", "");
            if (!n.isEmpty() && n.chars().filter(ch -> ch == '.').count() <= 1) return new BigDecimal(n).setScale(2, RoundingMode.HALF_UP);
        }
        return null;
    }

    static LocalDate date(Cell c) {
        Object v = raw(c);
        if (v instanceof Double d && d > 1000) return DateUtil.getLocalDateTime(d).toLocalDate();
        if (v instanceof String s) {
            for (String p : List.of("yyyy-MM-dd", "d/M/yyyy", "d-M-yyyy", "d MMM yyyy", "d-MMM-yyyy", "M/d/yyyy")) {
                try { return LocalDate.parse(s, java.time.format.DateTimeFormatter.ofPattern(p, Locale.ENGLISH)); }
                catch (Exception ignored) { /* try next */ }
            }
        }
        return null;
    }

    /** Excel drops the leading 0 of Egyptian mobiles (1012345678 -> 01012345678). */
    static String phone(Cell c) {
        String s = text(c);
        if (s == null) return null;
        String digits = s.replaceAll("\\D", "");
        if (digits.length() < 7) return null;
        if (!s.startsWith("+") && digits.length() == 10 && digits.startsWith("1")) return Phones.orAsIs("0" + digits);
        return Phones.orAsIs(s);
    }

    private static String mostFrequent(List<String> values, String fallback) {
        if (values.isEmpty()) return fallback;
        Map<String, Long> freq = values.stream().collect(Collectors.groupingBy(v -> v, LinkedHashMap::new, Collectors.counting()));
        return freq.entrySet().stream().max(Map.Entry.comparingByValue()).map(Map.Entry::getKey).orElse(fallback);
    }

    private static BigDecimal mostFrequentNumber(List<BigDecimal> values) {
        if (values.isEmpty()) return null;
        Map<BigDecimal, Long> freq = values.stream().collect(Collectors.groupingBy(v -> v, Collectors.counting()));
        return freq.entrySet().stream()
                .max(Comparator.<Map.Entry<BigDecimal, Long>>comparingLong(Map.Entry::getValue).thenComparing(Map.Entry::getKey))
                .map(Map.Entry::getKey).orElse(null);
    }

    private static String join(String sep, String... parts) {
        String s = Arrays.stream(parts).filter(p -> p != null && !p.isBlank()).collect(Collectors.joining(sep));
        return s.isEmpty() ? null : s;
    }

    private static String trim(String s, int max) {
        if (s == null) return null;
        return s.length() <= max ? s : s.substring(0, max);
    }

}
