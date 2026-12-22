package com.poms.service;

import com.poms.common.ApiException;
import com.poms.security.Access;
import com.poms.web.dto.EmployeeDtos.EmployeeSummary;
import com.poms.web.dto.EmployeeDtos.VacancyDto;
import com.poms.web.dto.ExportDtos.ExcelExportRequest;
import com.poms.web.dto.ExportDtos.ExportColumns;
import com.poms.web.dto.RenewalDtos.RenewalRow;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.ss.util.WorkbookUtil;
import org.apache.poi.xssf.usermodel.XSSFCellStyle;
import org.apache.poi.xssf.usermodel.XSSFColor;
import org.apache.poi.xssf.usermodel.XSSFFont;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;
import java.util.function.Function;

/**
 * Excel sheets from the Employees / Candidates page: employees, vacant positions or upcoming renewals; the selected
 * rows or everything (optionally only some projects), on one sheet or one sheet per project. Columns follow the
 * fields the user's role may see. Only for users given "Excel exports".
 */
@Service
public class ExcelExportService {

    public static final String NO_PROJECT = "No project";

    private final EmployeeService employees;
    private final RenewalService renewals;
    private final ClockService clock;

    public ExcelExportService(EmployeeService employees, RenewalService renewals, ClockService clock) {
        this.employees = employees; this.renewals = renewals; this.clock = clock;
    }

    /** A file: its name and bytes. */
    public record File(String name, byte[] bytes) {}

    private record Col<T>(String name, Function<T, Object> value) {}

    public File export(ExcelExportRequest req) {
        Set<Long> ids = req.ids() == null ? Set.of() : new HashSet<>(req.ids());
        Set<String> projects = req.projects() == null ? Set.of() : new HashSet<>(req.projects());
        boolean perProject = Boolean.TRUE.equals(req.perProject());
        Set<String> statuses = req.statusSet();
        String day = clock.today().toString();
        return switch (req.source()) {
            case "VACANCIES" -> {
                // opened positions only: someone filled is under Employees (waiting to join, then hired)
                List<VacancyDto> rows = employees.listVacancies(null).stream()
                        .filter(v -> !"FILLED".equals(v.status()))
                        .filter(v -> statuses.isEmpty() || statuses.contains(v.status()))
                        .filter(v -> ids.isEmpty() || ids.contains(v.id()))
                        .filter(v -> projects.isEmpty() || projects.contains(project(v.projectName())))
                        .sorted(Comparator.comparing((VacancyDto v) -> project(v.projectName())).thenComparing(VacancyDto::id)).toList();
                yield new File("opened-positions-" + day + ".xlsx", write("Opened positions", rows, pick(vacancyColumns(), req.columns()), v -> project(v.projectName()), perProject, req.table()));
            }
            case "RENEWALS" -> {
                List<RenewalRow> rows = renewalRows(req).stream()
                        .filter(r -> ids.isEmpty() || ids.contains(r.id()))
                        .filter(r -> projects.isEmpty() || projects.contains(project(r.projectName()))).toList();
                yield new File("upcoming-renewals-" + day + ".xlsx", write("Upcoming renewals", rows, pick(renewalColumns(), req.columns()), r -> project(r.projectName()), perProject, req.table()));
            }
            default -> {
                List<EmployeeSummary> rows = employees.list(null, null).stream()
                        .filter(s -> statuses.isEmpty() || statuses.contains(s.status()))
                        .filter(s -> ids.isEmpty() || ids.contains(s.id()))
                        .filter(s -> projects.isEmpty() || projects.contains(project(s.projectName())))
                        .sorted(Comparator.comparing((EmployeeSummary s) -> project(s.projectName())).thenComparing(EmployeeSummary::employeeId,
                                Comparator.nullsLast(Comparator.naturalOrder()))).toList();
                yield new File("employees-" + day + ".xlsx", write("Employees", rows, pick(employeeColumns(), req.columns()), s -> project(s.projectName()), perProject, req.table()));
            }
        };
    }

    /** A table put together on screen: one sheet, a titled table per group. Text stays text, whatever it starts with. */
    public File table(com.poms.web.dto.ExportDtos.TableRequest req) {
        List<Col<List<Object>>> cols = new ArrayList<>();
        for (int i = 0; i < req.columns().size(); i++) {
            int at = i;
            cols.add(new Col<>(req.columns().get(i), r -> {
                Object v = at < r.size() ? r.get(at) : null;
                if (v == null || v instanceof Number) return v;
                String s = v.toString();
                return s.length() > 32000 ? s.substring(0, 32000) : s;
            }));
        }
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            TableStyles ts = new TableStyles(wb);
            Sheet sh = wb.createSheet(WorkbookUtil.createSafeSheetName(req.name()));
            int r = 0;
            for (var g : req.groups()) r = block(sh, ts, r, g.title() == null || g.title().isBlank() ? req.name() : g.title(), g.rows(), cols) + 1;
            fit(sh, cols.size());
            wb.write(out);
            return new File(req.name().replaceAll("[^A-Za-z0-9 _-]", " ").trim().replaceAll("\\s+", "-").toLowerCase(Locale.ROOT) + "-" + clock.today() + ".xlsx", out.toByteArray());
        } catch (IOException e) { throw new IllegalStateException("Could not build the Excel file", e); }
    }

    /** The chosen people only (the bulk bar's "Export to Excel"). */
    public byte[] employees(List<Long> ids) {
        return export(new ExcelExportRequest("EMPLOYEES", ids, null, null, null, null, null, null, false, null, null, "LIST")).bytes();
    }

    /** The fields this user may export for a source, and the ones ticked at first. */
    public ExportColumns columns(String source) {
        List<String> all = switch (source == null ? "" : source.toUpperCase()) {
            case "VACANCIES" -> names(vacancyColumns());
            case "RENEWALS" -> names(renewalColumns());
            default -> names(employeeColumns());
        };
        List<String> wanted = switch (source == null ? "" : source.toUpperCase()) {
            case "VACANCIES" -> List.of("Position ID", "Role", "Team", "Status", "PO", "Line", "Opened on", "Days open");
            case "RENEWALS" -> List.of("Full name", "Role", "Team", "PO", "Line", "Due", "Due by", "Days left");
            default -> List.of("Full name", "Role", "Team", "Status", "PO", "Line", "Hire date", "Contract end");
        };
        return new ExportColumns(all, wanted.stream().filter(all::contains).toList());
    }

    private static <T> List<String> names(List<Col<T>> cols) { return cols.stream().map(Col::name).toList(); }

    /** Only the chosen columns, in the chosen order; fields the user can't see are never added. Nothing chosen = all. */
    private static <T> List<Col<T>> pick(List<Col<T>> all, List<String> chosen) {
        if (chosen == null || chosen.isEmpty()) return all;
        Map<String, Col<T>> byName = new LinkedHashMap<>();
        for (Col<T> c : all) byName.put(c.name().toLowerCase(Locale.ROOT), c);
        List<Col<T>> out = chosen.stream().filter(Objects::nonNull).map(n -> byName.get(n.trim().toLowerCase(Locale.ROOT)))
                .filter(Objects::nonNull).distinct().toList();
        if (out.isEmpty()) throw ApiException.rule("Choose at least one column.", Map.of("columns", "Choose at least one column."));
        return out;
    }

    private static String project(String name) { return name == null || name.isBlank() ? NO_PROJECT : name; }

    /** Renewals due from the chosen month for N months (contract ends, or PO ends), plus the overdue ones if asked. */
    private List<RenewalRow> renewalRows(ExcelExportRequest req) {
        String type = "PO".equalsIgnoreCase(req.renewalType()) ? "PO" : "CONTRACT";
        YearMonth from;
        try { from = req.month() == null || req.month().isBlank() ? YearMonth.from(clock.today()) : YearMonth.parse(req.month()); }
        catch (java.time.format.DateTimeParseException e) { throw ApiException.rule("Invalid month.", Map.of("month", "Use yyyy-MM.")); }
        int months = req.months() == null ? 1 : Math.max(1, Math.min(24, req.months()));
        Map<Long, RenewalRow> out = new LinkedHashMap<>();
        if (Boolean.TRUE.equals(req.includeOverdue()))
            renewals.list(from, type, true).rows().forEach(r -> out.putIfAbsent(r.id(), r));
        for (int i = 0; i < months; i++)
            renewals.list(from.plusMonths(i), type, false).rows().forEach(r -> out.putIfAbsent(r.id(), r));
        return out.values().stream().sorted(Comparator.comparing((RenewalRow r) -> project(r.projectName()))
                .thenComparing(RenewalRow::dueDate, Comparator.nullsLast(Comparator.naturalOrder())).thenComparing(RenewalRow::fullName)).toList();
    }

    // ------------------------------------------------------------------ columns (hidden fields are left out)

    private static List<Col<EmployeeSummary>> employeeColumns() {
        boolean sal = Access.seesSalary(), bud = Access.seesBudget(), con = Access.seesContacts();
        List<Col<EmployeeSummary>> c = new ArrayList<>(List.of(
                new Col<>("HR code", EmployeeSummary::employeeId), new Col<>("Full name", EmployeeSummary::fullName),
                new Col<>("Short name", EmployeeSummary::shortName), new Col<>("Role", EmployeeSummary::role),
                new Col<>("Team", EmployeeSummary::team), new Col<>("Status", s -> label(s.status())),
                new Col<>("Project", s -> project(s.projectName())), new Col<>("PO", EmployeeSummary::currentPoNumber),
                new Col<>("Line", EmployeeSummary::currentLineNumber)));
        if (Access.seesUnitPrice()) c.addAll(List.of(new Col<>("Unit price", EmployeeSummary::billingRate), new Col<>("PO line price", EmployeeSummary::linePrice)));
        c.add(new Col<>("Currency", EmployeeSummary::currency));
        if (bud) c.add(new Col<>("Position budget", EmployeeSummary::positionBudget));
        if (sal) c.add(new Col<>("Current salary", EmployeeSummary::monthlySalary));
        c.addAll(List.of(new Col<>("Hire date", EmployeeSummary::hireDate), new Col<>("Last working day", EmployeeSummary::lastWorkingDay),
                new Col<>("Contract end", EmployeeSummary::contractEndDate)));
        if (con) c.addAll(List.of(new Col<>("Email", EmployeeSummary::email), new Col<>("Phone", EmployeeSummary::phone)));
        return c;
    }

    private static List<Col<VacancyDto>> vacancyColumns() {
        boolean bud = Access.seesBudget();
        List<Col<VacancyDto>> c = new ArrayList<>(List.of(
                new Col<>("Position ID", v -> com.poms.domain.VacantPosition.code(v.id())), new Col<>("Status", v -> label(v.status())),
                new Col<>("Project", v -> project(v.projectName())), new Col<>("Role", VacancyDto::role), new Col<>("Team", VacancyDto::team),
                new Col<>("PO", v -> v.poMissing() ? "No PO yet" : v.poNumber()), new Col<>("Line", VacancyDto::lineNumber),
                new Col<>("Line description", VacancyDto::lineDescription)));
        if (Access.seesUnitPrice()) c.add(new Col<>("Unit price", VacancyDto::monthlyRate));
        c.add(new Col<>("Currency", VacancyDto::currency));
        if (bud) c.add(new Col<>("Position budget", VacancyDto::positionBudget));
        c.addAll(List.of(new Col<>("Available from", VacancyDto::availableFrom),
                new Col<>("Opened on", VacancyDto::openedOn), new Col<>("Days open", VacancyDto::daysOpen), new Col<>("Days on hold", VacancyDto::daysOnHold),
                new Col<>("On hold since", VacancyDto::holdSince), new Col<>("Hold reason", VacancyDto::holdReason),
                new Col<>("Replaces", v -> join(v.vacatedByEmployeeId(), v.vacatedByName())),
                new Col<>("Filled by", v -> join(v.filledByEmployeeId(), v.filledByName())), new Col<>("Filled on", VacancyDto::filledAt),
                new Col<>("Notes", VacancyDto::notes), new Col<>("Cancel reason", VacancyDto::cancelReason)));
        return c;
    }

    private static List<Col<RenewalRow>> renewalColumns() {
        return List.of(new Col<>("HR code", RenewalRow::hrCode), new Col<>("Full name", RenewalRow::fullName),
                new Col<>("Role", RenewalRow::role), new Col<>("Team", RenewalRow::team),
                new Col<>("Project", r -> project(r.projectName())), new Col<>("PO", RenewalRow::poNumber),
                new Col<>("Line", RenewalRow::lineNumber), new Col<>("Line description", RenewalRow::lineDescription),
                new Col<>("Contract end", RenewalRow::contractEndDate), new Col<>("PO end", RenewalRow::poEndDate),
                new Col<>("Due", RenewalRow::dueDate), new Col<>("Due by", r -> "PO_END".equals(r.dueSource()) ? "PO end" : "Contract end"),
                new Col<>("Days left", r -> r.dueDate() == null ? null : r.daysLeft()),
                new Col<>("Client SPOC", RenewalRow::spocName), new Col<>("SPOC email", RenewalRow::spocEmail));
    }

    private static String label(String status) {
        return status == null ? null : (status.charAt(0) + status.substring(1).toLowerCase()).replace('_', ' ');
    }

    private static String join(String code, String name) {
        if (code == null && name == null) return null;
        return code == null ? name : name == null ? code : code + " · " + name;
    }

    // ------------------------------------------------------------------ workbook

    private <T> byte[] write(String title, List<T> rows, List<Col<T>> cols, Function<T, String> projectOf, boolean perProject, boolean table) {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Styles st = new Styles(wb);
            // projects A-Z, "No project" last
            Map<String, List<T>> byProject = new TreeMap<>(Comparator.comparing((String p) -> p.equals(NO_PROJECT)).thenComparing(String.CASE_INSENSITIVE_ORDER));
            for (T r : rows) byProject.computeIfAbsent(projectOf.apply(r), k -> new ArrayList<>()).add(r);
            if (table) {
                TableStyles ts = new TableStyles(wb);
                if (!perProject) {
                    // one sheet: a titled table per project, one under the other
                    Sheet sh = wb.createSheet(WorkbookUtil.createSafeSheetName(title));
                    int r = 0;
                    if (byProject.isEmpty()) r = block(sh, ts, r, title, List.of(), cols);
                    for (Map.Entry<String, List<T>> e : byProject.entrySet()) r = block(sh, ts, r, e.getKey(), e.getValue(), cols) + 1;
                    fit(sh, cols.size());
                } else {
                    Sheet sum = wb.createSheet("Summary");
                    List<Col<Map.Entry<String, List<T>>>> sumCols = List.of(new Col<>("Project", Map.Entry::getKey), new Col<>(title, e -> e.getValue().size()));
                    int end = block(sum, ts, 0, title + " by project", new ArrayList<>(byProject.entrySet()), sumCols);
                    Row total = sum.createRow(end);
                    tcell(total, 0, "Total", ts.head); tcell(total, 1, rows.size(), ts.head);
                    fit(sum, 2);
                    Set<String> used = new HashSet<>(List.of("summary"));
                    for (Map.Entry<String, List<T>> e : byProject.entrySet()) {
                        Sheet sh = wb.createSheet(unique(e.getKey(), used));
                        block(sh, ts, 0, e.getKey(), e.getValue(), cols);
                        sh.createFreezePane(0, 2);
                        fit(sh, cols.size());
                    }
                }
            } else if (!perProject) {
                sheet(wb, st, title, rows, cols);
            } else {
                // summary first: how many rows each project has
                Sheet sum = wb.createSheet("Summary");
                Row h = sum.createRow(0);
                cell(h, 0, "Project", st.head); cell(h, 1, title, st.head);
                int i = 1;
                for (Map.Entry<String, List<T>> e : byProject.entrySet()) {
                    Row r = sum.createRow(i++);
                    cell(r, 0, e.getKey(), null); cell(r, 1, e.getValue().size(), null);
                }
                Row total = sum.createRow(i);
                cell(total, 0, "Total", st.head); cell(total, 1, rows.size(), st.head);
                sum.autoSizeColumn(0); sum.autoSizeColumn(1);
                Set<String> used = new HashSet<>(List.of("summary"));
                for (Map.Entry<String, List<T>> e : byProject.entrySet()) sheet(wb, st, unique(e.getKey(), used), e.getValue(), cols);
            }
            wb.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new IllegalStateException("Could not build the Excel file", e);
        }
    }

    /** Excel sheet names: at most 31 characters, no []:*?/\ and unique (case-insensitive). */
    private static String unique(String name, Set<String> used) {
        String base = WorkbookUtil.createSafeSheetName(name);
        if (base.length() > 28) base = base.substring(0, 28);
        String n = base;
        for (int k = 2; used.contains(n.toLowerCase()); k++) n = base + " " + k;
        used.add(n.toLowerCase());
        return n;
    }

    private static <T> void sheet(Workbook wb, Styles st, String name, List<T> rows, List<Col<T>> cols) {
        Sheet sh = wb.createSheet(WorkbookUtil.createSafeSheetName(name));
        Row h = sh.createRow(0);
        for (int i = 0; i < cols.size(); i++) cell(h, i, cols.get(i).name(), st.head);
        int r = 1;
        for (T row : rows) {
            Row x = sh.createRow(r++);
            for (int i = 0; i < cols.size(); i++) {
                Object v = cols.get(i).value().apply(row);
                cell(x, i, v, v instanceof BigDecimal ? st.money : v instanceof LocalDate ? st.date : null);
            }
        }
        if (!rows.isEmpty()) sh.setAutoFilter(new CellRangeAddress(0, rows.size(), 0, cols.size() - 1));
        for (int i = 0; i < cols.size(); i++) sh.autoSizeColumn(i);
        sh.createFreezePane(0, 1);
    }

    /**
     * A report-style table: the title (project name) in bold red across the table, a dark blue header row with
     * white bold text, then the rows, everything centred with borders. Returns the next free row.
     */
    private static <T> int block(Sheet sh, TableStyles st, int r, String title, List<T> rows, List<Col<T>> cols) {
        int n = cols.size();
        Row t = sh.createRow(r);
        t.setHeightInPoints(21);
        for (int i = 0; i < n; i++) tcell(t, i, i == 0 ? title : null, st.title);
        if (n > 1) sh.addMergedRegion(new CellRangeAddress(r, r, 0, n - 1));
        Row h = sh.createRow(r + 1);
        h.setHeightInPoints(20);
        for (int i = 0; i < n; i++) tcell(h, i, cols.get(i).name(), st.head);
        int x = r + 2;
        for (T row : rows) {
            Row line = sh.createRow(x++);
            line.setHeightInPoints(17);
            for (int i = 0; i < n; i++) {
                Object v = cols.get(i).value().apply(row);
                tcell(line, i, v, v instanceof BigDecimal ? st.money : v instanceof LocalDate ? st.date : st.body);
            }
        }
        return x;
    }

    /** Fit columns to their content, within sensible limits (titles span the table, so they don't count). */
    private static void fit(Sheet sh, int n) {
        for (int i = 0; i < n; i++) {
            sh.autoSizeColumn(i);
            sh.setColumnWidth(i, Math.max(12 * 256, Math.min(60 * 256, sh.getColumnWidth(i) + 3 * 256)));
        }
    }

    /** Like cell(), but always creates the cell so empty ones keep their borders. */
    private static void tcell(Row row, int i, Object v, CellStyle style) {
        Cell c = row.createCell(i);
        c.setCellStyle(style);
        if (v == null) return;
        if (v instanceof BigDecimal b) c.setCellValue(b.doubleValue());
        else if (v instanceof Number num) c.setCellValue(num.doubleValue());
        else if (v instanceof LocalDate d) c.setCellValue(d);
        else c.setCellValue(v.toString());
    }

    private static final class TableStyles {
        static final byte[] HEAD_BLUE = {(byte) 0x1F, (byte) 0x5C, (byte) 0x7E};
        static final byte[] TITLE_RED = {(byte) 0xFF, 0, 0};
        final CellStyle title, head, body, date, money;

        TableStyles(XSSFWorkbook wb) {
            DataFormat df = wb.createDataFormat();
            XSSFFont titleFont = wb.createFont();
            titleFont.setBold(true); titleFont.setFontHeightInPoints((short) 14); titleFont.setColor(new XSSFColor(TITLE_RED, null));
            XSSFFont headFont = wb.createFont();
            headFont.setBold(true); headFont.setFontHeightInPoints((short) 12); headFont.setColor(new XSSFColor(new byte[]{(byte) 0xFF, (byte) 0xFF, (byte) 0xFF}, null));
            XSSFFont bodyFont = wb.createFont();
            bodyFont.setFontHeightInPoints((short) 11);

            title = base(wb, titleFont);
            XSSFCellStyle h = base(wb, headFont);
            h.setFillForegroundColor(new XSSFColor(HEAD_BLUE, null));
            h.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            h.setWrapText(true);
            head = h;
            body = base(wb, bodyFont);
            date = base(wb, bodyFont);
            date.setDataFormat(df.getFormat("d-mmm-yyyy"));
            money = base(wb, bodyFont);
            money.setDataFormat(df.getFormat("#,##0.00"));
        }

        private static XSSFCellStyle base(XSSFWorkbook wb, Font f) {
            XSSFCellStyle s = wb.createCellStyle();
            s.setFont(f);
            s.setAlignment(HorizontalAlignment.CENTER);
            s.setVerticalAlignment(VerticalAlignment.CENTER);
            s.setBorderTop(BorderStyle.THIN); s.setBorderBottom(BorderStyle.THIN);
            s.setBorderLeft(BorderStyle.THIN); s.setBorderRight(BorderStyle.THIN);
            return s;
        }
    }

    private static void cell(Row row, int i, Object v, CellStyle style) {
        if (v == null) return;
        Cell c = row.createCell(i);
        if (v instanceof BigDecimal b) c.setCellValue(b.doubleValue());
        else if (v instanceof Number n) c.setCellValue(n.doubleValue());
        else if (v instanceof LocalDate d) c.setCellValue(d);
        else c.setCellValue(v.toString());
        if (style != null) c.setCellStyle(style);
    }

    private static final class Styles {
        final CellStyle head, date, money;
        Styles(Workbook wb) {
            head = wb.createCellStyle();
            Font f = wb.createFont(); f.setBold(true); head.setFont(f);
            head.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
            head.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            date = wb.createCellStyle();
            date.setDataFormat(wb.getCreationHelper().createDataFormat().getFormat("yyyy-mm-dd"));
            money = wb.createCellStyle();
            money.setDataFormat(wb.getCreationHelper().createDataFormat().getFormat("#,##0.00"));
        }
    }
}
