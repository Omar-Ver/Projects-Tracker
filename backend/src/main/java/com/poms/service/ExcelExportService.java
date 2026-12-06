package com.poms.service;

import com.poms.common.ApiException;
import com.poms.security.Access;
import com.poms.web.dto.EmployeeDtos.EmployeeSummary;
import com.poms.web.dto.EmployeeDtos.VacancyDto;
import com.poms.web.dto.ExportDtos.ExcelExportRequest;
import com.poms.web.dto.RenewalDtos.RenewalRow;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.ss.util.WorkbookUtil;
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
        String status = req.status() == null || req.status().isBlank() ? null : req.status().trim().toUpperCase();
        String day = clock.today().toString();
        return switch (req.source()) {
            case "VACANCIES" -> {
                List<VacancyDto> rows = employees.listVacancies(status).stream()
                        .filter(v -> ids.isEmpty() || ids.contains(v.id()))
                        .filter(v -> projects.isEmpty() || projects.contains(project(v.projectName())))
                        .sorted(Comparator.comparing((VacancyDto v) -> project(v.projectName())).thenComparing(VacancyDto::id)).toList();
                yield new File("vacant-positions-" + day + ".xlsx", write("Vacant positions", rows, vacancyColumns(), v -> project(v.projectName()), perProject));
            }
            case "RENEWALS" -> {
                List<RenewalRow> rows = renewalRows(req).stream()
                        .filter(r -> ids.isEmpty() || ids.contains(r.id()))
                        .filter(r -> projects.isEmpty() || projects.contains(project(r.projectName()))).toList();
                yield new File("upcoming-renewals-" + day + ".xlsx", write("Upcoming renewals", rows, renewalColumns(), r -> project(r.projectName()), perProject));
            }
            default -> {
                List<EmployeeSummary> rows = employees.list(null, status).stream()
                        .filter(s -> ids.isEmpty() || ids.contains(s.id()))
                        .filter(s -> projects.isEmpty() || projects.contains(project(s.projectName())))
                        .sorted(Comparator.comparing((EmployeeSummary s) -> project(s.projectName())).thenComparing(EmployeeSummary::employeeId,
                                Comparator.nullsLast(Comparator.naturalOrder()))).toList();
                yield new File("employees-" + day + ".xlsx", write("Employees", rows, employeeColumns(), s -> project(s.projectName()), perProject));
            }
        };
    }

    /** The chosen people only (the bulk bar's "Export to Excel"). */
    public byte[] employees(List<Long> ids) {
        return export(new ExcelExportRequest("EMPLOYEES", ids, null, null, null, null, null, null, false)).bytes();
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
                new Col<>("Line", EmployeeSummary::currentLineNumber), new Col<>("Unit price", EmployeeSummary::billingRate),
                new Col<>("Currency", EmployeeSummary::currency)));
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
                new Col<>("Vacancy #", VacancyDto::id), new Col<>("Status", v -> label(v.status())),
                new Col<>("Project", v -> project(v.projectName())), new Col<>("Role", VacancyDto::role), new Col<>("Team", VacancyDto::team),
                new Col<>("PO", v -> v.poMissing() ? "No PO yet" : v.poNumber()), new Col<>("Line", VacancyDto::lineNumber),
                new Col<>("Line description", VacancyDto::lineDescription), new Col<>("Unit price", VacancyDto::monthlyRate),
                new Col<>("Currency", VacancyDto::currency)));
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
                new Col<>("Project SPOC", RenewalRow::spocName), new Col<>("SPOC email", RenewalRow::spocEmail));
    }

    private static String label(String status) {
        return status == null ? null : (status.charAt(0) + status.substring(1).toLowerCase()).replace('_', ' ');
    }

    private static String join(String code, String name) {
        if (code == null && name == null) return null;
        return code == null ? name : name == null ? code : code + " · " + name;
    }

    // ------------------------------------------------------------------ workbook

    private <T> byte[] write(String title, List<T> rows, List<Col<T>> cols, Function<T, String> projectOf, boolean perProject) {
        try (Workbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Styles st = new Styles(wb);
            if (!perProject) {
                sheet(wb, st, title, rows, cols);
            } else {
                Map<String, List<T>> byProject = new TreeMap<>();
                for (T r : rows) byProject.computeIfAbsent(projectOf.apply(r), k -> new ArrayList<>()).add(r);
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
