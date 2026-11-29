package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.Employee;
import com.poms.domain.EmployeeStatus;
import com.poms.domain.SalaryChange;
import com.poms.domain.SalaryChange.Status;
import com.poms.repository.EmployeeRepository;
import com.poms.repository.SalaryChangeRepository;
import org.apache.poi.ss.usermodel.*;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

/**
 * Annual increases: a sheet of HR code + increase percentage, applied to each person's current salary on a chosen
 * effective date. A future date schedules the increase; the daily job applies it on that date (and, with the date
 * simulator, un-applies it if the system date moves back before it).
 */
@Service
public class SalaryIncreaseService {

    private static final List<String> CODE_HEADERS = List.of("hrcode", "employeeid", "empid", "employeecode", "code", "id");
    private static final List<String> PCT_HEADERS = List.of("increase", "increasepercentage", "increasepct", "increasepercent",
            "percentage", "percent", "pct", "raise", "increaserate");
    private static final BigDecimal MAX_PCT = new BigDecimal("100");

    public record Row(int row, String hrCode, Long employeePk, String name, String status, BigDecimal currentSalary,
                      BigDecimal pct, BigDecimal newSalary, String result, String message) {}

    public record Report(boolean applied, String batchId, String fileName, LocalDate effectiveDate, boolean scheduled,
                         int rowsRead, int ready, int skipped, BigDecimal monthlyIncrease, List<Row> rows) {}

    public record ChangeDto(Long id, String batchId, Long employeePk, String employeeId, String employeeName,
                            LocalDate effectiveDate, BigDecimal increasePct, BigDecimal oldSalary, BigDecimal newSalary,
                            BigDecimal projectedSalary, String status, String sourceFile, String createdBy, Instant createdAt,
                            Instant appliedAt) {}

    private final SalaryChangeRepository changes;
    private final EmployeeRepository employees;
    private final ClockService clock;
    private final AuditService audit;

    public SalaryIncreaseService(SalaryChangeRepository changes, EmployeeRepository employees, ClockService clock, AuditService audit) {
        this.changes = changes; this.employees = employees; this.clock = clock; this.audit = audit;
    }

    // ================================================================== import

    @Transactional
    public Report importSheet(InputStream in, String fileName, LocalDate effectiveDate, boolean apply) {
        if (effectiveDate == null) throw ApiException.rule("Choose the effective date.", Map.of("effectiveDate", "Pick the day, month and year."));
        LocalDate today = clock.today();
        if (effectiveDate.isBefore(today.minusYears(1)) || effectiveDate.isAfter(today.plusYears(2)))
            throw ApiException.rule("Effective date out of range.", Map.of("effectiveDate", "Use a date within a year back or two years ahead."));

        List<Row> rows = new ArrayList<>();
        int read = 0;
        Set<String> seen = new HashSet<>();
        Map<Row, Employee> ready = new LinkedHashMap<>();
        try (Workbook wb = WorkbookFactory.create(in)) {
            Sheet sheet = null; int header = -1, codeCol = -1, pctCol = -1;
            outer:
            for (Sheet s : wb) {
                for (int r = s.getFirstRowNum(); r <= Math.min(s.getLastRowNum(), s.getFirstRowNum() + 15); r++) {
                    org.apache.poi.ss.usermodel.Row x = s.getRow(r);
                    if (x == null) continue;
                    int c1 = -1, c2 = -1;
                    for (Cell c : x) {
                        String k = key(text(c));
                        if (c1 < 0 && CODE_HEADERS.contains(k)) c1 = c.getColumnIndex();
                        if (c2 < 0 && (PCT_HEADERS.contains(k) || k.startsWith("increase"))) c2 = c.getColumnIndex();
                    }
                    if (c1 >= 0 && c2 >= 0) { sheet = s; header = r; codeCol = c1; pctCol = c2; break outer; }
                }
            }
            if (sheet == null)
                throw ApiException.rule("No header row with \"HR Code\" and \"Increase %\" columns was found in " + fileName + ".");

            for (int r = header + 1; r <= sheet.getLastRowNum(); r++) {
                org.apache.poi.ss.usermodel.Row x = sheet.getRow(r);
                if (x == null) continue;
                String code = text(x.getCell(codeCol));
                Cell pctCell = x.getCell(pctCol);
                String pctText = text(pctCell);
                if (code == null && pctText == null) continue;
                read++;
                int n = r + 1;
                if (code == null) { rows.add(skip(n, null, null, "No HR code")); continue; }
                code = Normalizer.employeeId(code);
                BigDecimal pct = percent(pctCell);
                Employee e = employees.findByEmployeeIdIgnoreCase(code).orElse(null);
                if (e == null) { rows.add(skip(n, code, null, "HR code not found in the system")); continue; }
                if (!seen.add(code)) { rows.add(skip(n, code, e, "Listed twice in the sheet - only the first row is used")); continue; }
                if (pct == null) { rows.add(skip(n, code, e, "Increase \"" + Objects.requireNonNullElse(pctText, "") + "\" is not a percentage")); continue; }
                if (pct.signum() <= 0 || pct.compareTo(MAX_PCT) > 0) { rows.add(skip(n, code, e, "Increase must be more than 0% and at most 100%")); continue; }
                if (e.getStatus() == EmployeeStatus.RESIGNED) { rows.add(skip(n, code, e, "Resigned")); continue; }
                if (e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(effectiveDate)) {
                    rows.add(skip(n, code, e, "Leaves on " + e.getLastWorkingDay() + ", before the effective date")); continue;
                }
                if (e.getMonthlySalary() == null || e.getMonthlySalary().signum() <= 0) { rows.add(skip(n, code, e, "No current salary in the system")); continue; }
                final String c = code;
                boolean dup = changes.findByEmployeeIdOrderByEffectiveDateDescIdDesc(e.getId()).stream()
                        .anyMatch(ch -> ch.getStatus() != Status.CANCELLED && ch.getEffectiveDate().equals(effectiveDate));
                if (dup) { rows.add(skip(n, c, e, "Already has an increase on " + effectiveDate)); continue; }
                BigDecimal base = projectedSalary(e, effectiveDate);
                Row ok = new Row(n, code, e.getId(), e.getFullName(), e.getStatus().name(), base, pct, raise(base, pct), "READY", null);
                rows.add(ok);
                ready.put(ok, e);
            }
        } catch (IOException | RuntimeException ex) {
            if (ex instanceof ApiException a) throw a;
            throw ApiException.rule("Couldn't read " + fileName + " as an Excel workbook (.xlsx): " + ex.getMessage());
        }

        BigDecimal monthly = ready.keySet().stream().map(r -> r.newSalary().subtract(r.currentSalary())).reduce(BigDecimal.ZERO, BigDecimal::add);
        boolean scheduled = effectiveDate.isAfter(today);
        if (!apply)
            return new Report(false, null, fileName, effectiveDate, scheduled, read, ready.size(), read - ready.size(), monthly, rows);
        if (ready.isEmpty()) throw ApiException.rule("No rows are ready to apply - check the list.");

        String batch = "INC-" + effectiveDate.toString().replace("-", "") + "-" + UUID.randomUUID().toString().substring(0, 6).toUpperCase(Locale.ROOT);
        String user = currentUser();
        for (Map.Entry<Row, Employee> en : ready.entrySet()) {
            Employee e = en.getValue();
            SalaryChange ch = changes.save(new SalaryChange(e, batch, effectiveDate, en.getKey().pct(), fileName, user));
            audit.record(scheduled ? "SALARY_INCREASE_SCHEDULED" : "SALARY_INCREASE_ADDED", "Employee", e.getId(), e.getEmployeeId(),
                    "+" + ch.getIncreasePct().stripTrailingZeros().toPlainString() + "% from " + effectiveDate + " (" + batch + ", " + fileName + ")");
        }
        audit.record("SALARY_INCREASE_IMPORTED", "Settings", null, batch, ready.size() + " increase(s) effective " + effectiveDate
                + " from " + fileName + "; " + (read - ready.size()) + " row(s) skipped");
        changes.flush();
        if (!scheduled) applyDue(today);
        return new Report(true, batch, fileName, effectiveDate, scheduled, read, ready.size(), read - ready.size(), monthly, rows);
    }

    // ================================================================== daily job

    /** Apply every scheduled increase whose date has come. Returns messages for the job log. */
    @Transactional
    public List<String> applyDue(LocalDate today) {
        List<String> out = new ArrayList<>();
        for (SalaryChange ch : changes.findByStatusAndEffectiveDateLessThanEqualOrderByEffectiveDateAscIdAsc(Status.SCHEDULED, today)) {
            Employee e = ch.getEmployee();
            if (e.getMonthlySalary() == null) continue;
            BigDecimal old = e.getMonthlySalary();
            BigDecimal neu = raise(old, ch.getIncreasePct());
            e.setMonthlySalary(neu);
            ch.markApplied(old, neu);
            out.add(e.getEmployeeId() + " salary " + old.toPlainString() + " → " + neu.toPlainString() + " (+" + ch.getIncreasePct().stripTrailingZeros().toPlainString() + "%)");
            audit.recordSystem("SALARY_INCREASED", "Employee", e.getId(), e.getEmployeeId(), "Salary " + old.toPlainString() + " → " + neu.toPlainString()
                    + " (+" + ch.getIncreasePct().stripTrailingZeros().toPlainString() + "% effective " + ch.getEffectiveDate() + ", " + ch.getBatchId() + ")");
        }
        return out;
    }

    /** Date simulator moved back: un-apply increases dated after the new "today", newest first. */
    @Transactional
    public List<String> revertFuture(LocalDate today) {
        List<String> out = new ArrayList<>();
        for (SalaryChange ch : changes.findByStatusAndEffectiveDateAfterOrderByEffectiveDateDescIdDesc(Status.APPLIED, today)) {
            Employee e = ch.getEmployee();
            if (ch.getOldSalary() != null && e.getMonthlySalary() != null && e.getMonthlySalary().compareTo(ch.getNewSalary()) == 0)
                e.setMonthlySalary(ch.getOldSalary());
            out.add(e.getEmployeeId() + " increase of " + ch.getEffectiveDate() + " is scheduled again (system date moved back)");
            audit.recordSystem("SALARY_INCREASE_REVERTED", "Employee", e.getId(), e.getEmployeeId(),
                    "Salary back to " + ch.getOldSalary() + "; increase effective " + ch.getEffectiveDate() + " is scheduled again");
            ch.markScheduled();
        }
        return out;
    }

    // ================================================================== lists / cancel

    @Transactional(readOnly = true)
    public List<ChangeDto> list(boolean includeApplied) {
        Collection<Status> st = includeApplied ? List.of(Status.SCHEDULED, Status.APPLIED) : List.of(Status.SCHEDULED);
        return changes.findByStatusInOrderByEffectiveDateDescIdDesc(st).stream().map(this::dto).toList();
    }

    @Transactional(readOnly = true)
    public List<ChangeDto> forEmployee(Long employeePk) {
        return changes.findByEmployeeIdOrderByEffectiveDateDescIdDesc(employeePk).stream().map(this::dto).toList();
    }

    /** Cancel scheduled (not yet applied) increases: one change, or a whole batch. */
    @Transactional
    public int cancel(Long id, String batchId) {
        List<SalaryChange> list = id != null ? changes.findById(id).map(List::of).orElse(List.of()) : changes.findByBatchId(batchId);
        if (list.isEmpty()) throw ApiException.notFound("Increase not found.");
        int n = 0;
        for (SalaryChange ch : list) {
            if (ch.getStatus() != Status.SCHEDULED) continue;
            ch.cancel(); n++;
            audit.record("SALARY_INCREASE_CANCELLED", "Employee", ch.getEmployee().getId(), ch.getEmployee().getEmployeeId(),
                    "+" + ch.getIncreasePct().stripTrailingZeros().toPlainString() + "% from " + ch.getEffectiveDate() + " cancelled (" + ch.getBatchId() + ")");
        }
        if (n == 0) throw ApiException.rule("Only scheduled increases can be cancelled; applied ones are already in the salary.");
        return n;
    }

    // ================================================================== helpers

    /** Salary on the effective date: current salary with any earlier scheduled increases applied. */
    private BigDecimal projectedSalary(Employee e, LocalDate date) {
        BigDecimal s = e.getMonthlySalary();
        List<SalaryChange> pending = new ArrayList<>(changes.findByEmployeeIdOrderByEffectiveDateDescIdDesc(e.getId()));
        pending.sort(Comparator.comparing(SalaryChange::getEffectiveDate));
        for (SalaryChange ch : pending)
            if (ch.getStatus() == Status.SCHEDULED && ch.getEffectiveDate().isBefore(date)) s = raise(s, ch.getIncreasePct());
        return s;
    }

    private ChangeDto dto(SalaryChange ch) {
        Employee e = ch.getEmployee();
        BigDecimal projected = ch.getStatus() == Status.SCHEDULED && e.getMonthlySalary() != null
                ? raise(projectedSalary(e, ch.getEffectiveDate()), ch.getIncreasePct()) : null;
        return new ChangeDto(ch.getId(), ch.getBatchId(), e.getId(), e.getEmployeeId(), e.getFullName(), ch.getEffectiveDate(),
                ch.getIncreasePct(), ch.getOldSalary(), ch.getNewSalary(), projected, ch.getStatus().name(), ch.getSourceFile(),
                ch.getCreatedBy(), ch.getCreatedAt(), ch.getAppliedAt());
    }

    static BigDecimal raise(BigDecimal salary, BigDecimal pct) {
        return salary.multiply(BigDecimal.ONE.add(pct.movePointLeft(2))).setScale(2, RoundingMode.HALF_UP);
    }

    private static Row skip(int n, String code, Employee e, String why) {
        return new Row(n, code, e == null ? null : e.getId(), e == null ? null : e.getFullName(), e == null ? null : e.getStatus().name(),
                e == null ? null : e.getMonthlySalary(), null, null, "SKIPPED", why);
    }

    /** "10", "10%", "10.5 %" or a percent-formatted cell (0.1 shown as 10%) -> 10. A bare 0.1 is read as 10%. */
    static BigDecimal percent(Cell c) {
        if (c == null) return null;
        CellType t = c.getCellType() == CellType.FORMULA ? c.getCachedFormulaResultType() : c.getCellType();
        if (t == CellType.NUMERIC) {
            BigDecimal v = BigDecimal.valueOf(c.getNumericCellValue());
            String fmt = c.getCellStyle() == null ? "" : Objects.requireNonNullElse(c.getCellStyle().getDataFormatString(), "");
            if (fmt.contains("%") || (v.signum() > 0 && v.compareTo(BigDecimal.ONE) < 0)) v = v.movePointRight(2);
            return v.setScale(3, RoundingMode.HALF_UP);
        }
        if (t == CellType.STRING) {
            String s = c.getStringCellValue().replace("%", "").replace(",", ".").trim();
            try { return new BigDecimal(s).setScale(3, RoundingMode.HALF_UP); } catch (NumberFormatException ex) { return null; }
        }
        return null;
    }

    private static String text(Cell c) {
        if (c == null) return null;
        CellType t = c.getCellType() == CellType.FORMULA ? c.getCachedFormulaResultType() : c.getCellType();
        if (t == CellType.NUMERIC) return BigDecimal.valueOf(c.getNumericCellValue()).stripTrailingZeros().toPlainString();
        if (t == CellType.STRING) { String s = c.getStringCellValue().trim(); return s.isEmpty() ? null : s; }
        return null;
    }

    private static String key(String s) { return s == null ? "" : s.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", ""); }

    private static String currentUser() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        return a == null ? null : a.getName();
    }
}
