package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.Employee;
import com.poms.repository.EmployeeRepository;
import com.poms.web.dto.ImportDtos.*;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddressList;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;
import java.util.function.BiConsumer;
import java.util.function.Function;

/**
 * Updating people from any Excel sheet: the admin says which sheet column is which field and how rows find the
 * person (HR code, mobile number or name); the mapped fields are then changed or filled in. Nobody is added or
 * deleted, and an empty cell never clears a value. Also builds the blank sheets both imports accept.
 */
@Service
public class PeopleSheetService {

    /** A field a column can be mapped to. */
    private record Field(String key, String label, String type, boolean matchable, List<String> headers,
                         Function<Employee, Object> get, BiConsumer<Employee, Object> set, int max) {}

    private static final List<Field> FIELDS = List.of(
            new Field("hr", "HR code", "text", true, List.of("hrcode", "empid", "employeeid", "employeecode", "code", "id"),
                    Employee::getEmployeeId, (e, v) -> { e.setEmployeeId(Normalizer.employeeId((String) v)); e.setSystemEmployeeId(false); }, 30),
            new Field("phone", "Mobile number", "phone", true, List.of("mobile", "mobilenumber", "phone", "phonenumber", "mobileno", "phoneno"),
                    Employee::getPhone, (e, v) -> { e.setPhone((String) v); e.setPhoneNormalized(Normalizer.phone((String) v)); }, 255),
            new Field("name", "Full name", "text", true, List.of("fullname", "name", "employeename", "candidatename"),
                    Employee::getFullName, (e, v) -> e.setFullName((String) v), 150),
            new Field("shortName", "Short name", "text", false, List.of("shortname"), Employee::getShortName, (e, v) -> e.setShortName((String) v), 100),
            new Field("email", "Email", "email", false, List.of("email", "emailaddress", "mail"),
                    Employee::getEmail, (e, v) -> { e.setEmail((String) v); e.setEmailNormalized(Normalizer.email((String) v)); }, 255),
            new Field("role", "Title / role", "text", false, List.of("title", "jobtitle", "role", "position"), Employee::getRole, (e, v) -> e.setRole((String) v), 255),
            new Field("seniority", "Seniority", "text", false, List.of("seniority", "level", "senioritylevel"), Employee::getSeniority, (e, v) -> e.setSeniority((String) v), 50),
            new Field("team", "Team", "text", false, List.of("team"), Employee::getTeam, (e, v) -> e.setTeam((String) v), 100),
            new Field("recruiter", "Recruiter", "text", false, List.of("recruiter"), Employee::getRecruiter, (e, v) -> e.setRecruiter((String) v), 100),
            new Field("noticePeriod", "Notice period", "text", false, List.of("noticeperiod", "notice"), Employee::getNoticePeriod, (e, v) -> e.setNoticePeriod((String) v), 30),
            new Field("monthlySalary", "Salary", "number", false, List.of("salary", "expectedsalary", "currentsalary", "monthlysalary"),
                    Employee::getMonthlySalary, (e, v) -> e.setMonthlySalary((BigDecimal) v), 0),
            new Field("positionBudget", "Position budget", "number", false, List.of("positionbudget", "budget"),
                    Employee::getPositionBudget, (e, v) -> e.setPositionBudget((BigDecimal) v), 0),
            new Field("contractEndDate", "Contract end date", "date", false, List.of("contractenddate", "contractend", "contractexpiry", "contractexpirydate", "renewaldate"),
                    Employee::getContractEndDate, (e, v) -> e.setContractEndDate((LocalDate) v), 0),
            new Field("experienceYears", "Years of experience", "integer", false, List.of("experience", "experienceyears", "yearsofexperience", "yoe"),
                    Employee::getExperienceYears, (e, v) -> e.setExperienceYears((Integer) v), 0),
            new Field("skills", "Skills", "text", false, List.of("skills"), Employee::getSkills, (e, v) -> e.setSkills((String) v), 2000),
            new Field("notes", "Notes", "text", false, List.of("notes", "comment", "comments"), Employee::getNotes, (e, v) -> e.setNotes((String) v), 2000));

    private static final Map<String, Field> BY_KEY = new LinkedHashMap<>();
    static { FIELDS.forEach(f -> BY_KEY.put(f.key(), f)); }

    private final EmployeeRepository employees;
    private final AuditService audit;

    public PeopleSheetService(EmployeeRepository employees, AuditService audit) { this.employees = employees; this.audit = audit; }

    public static List<FieldOption> fieldOptions() {
        return FIELDS.stream().map(f -> new FieldOption(f.key(), f.label(), f.type(), f.matchable())).toList();
    }

    // ------------------------------------------------------------------ reading the columns

    /** The sheet's column headers with a few sample values each and the field each one most likely is. */
    public SheetColumns columns(InputStream in, String fileName, String sheetName) {
        try (Workbook wb = WorkbookFactory.create(in)) {
            Sheet sheet = pick(wb, sheetName, fileName);
            int header = headerRow(sheet);
            Row h = sheet.getRow(header);
            List<SheetColumn> cols = new ArrayList<>();
            Set<String> taken = new HashSet<>();
            for (Cell c : h) {
                String name = ExcelImportService.text(c);
                if (name == null) continue;
                List<String> samples = new ArrayList<>();
                for (int r = header + 1; r <= sheet.getLastRowNum() && samples.size() < 3; r++) {
                    Row x = sheet.getRow(r);
                    String v = x == null ? null : display(x.getCell(c.getColumnIndex()));
                    if (v != null) samples.add(v.length() > 40 ? v.substring(0, 40) + "…" : v);
                }
                String k = ExcelImportService.key(name);
                String suggested = FIELDS.stream().filter(f -> f.headers().contains(k) && !taken.contains(f.key())).map(Field::key).findFirst().orElse(null);
                if (suggested != null) taken.add(suggested);
                cols.add(new SheetColumn(c.getColumnIndex(), name, samples, suggested));
            }
            int rows = 0;
            for (int r = header + 1; r <= sheet.getLastRowNum(); r++) if (!blankRow(sheet.getRow(r))) rows++;
            List<String> sheets = new ArrayList<>();
            wb.forEach(s -> sheets.add(s.getSheetName()));
            return new SheetColumns(sheet.getSheetName(), sheets, header + 1, rows, cols, fieldOptions());
        } catch (IOException | RuntimeException ex) {
            throw unreadable(ex, fileName);
        }
    }

    // ------------------------------------------------------------------ preview / apply

    /**
     * Finds each row's person by the matchBy column and changes (or, with onlyEmpty, only fills in) the mapped fields.
     * Preview changes nothing; apply saves every change in one go.
     */
    @Transactional
    public PeopleUpdateReport update(InputStream in, String fileName, String sheetName, Map<Integer, String> mapping,
                                     String matchBy, boolean onlyEmpty, boolean apply) {
        Field key = BY_KEY.get(matchBy);
        if (key == null || !key.matchable()) throw ApiException.rule("Choose how rows find people: HR code, mobile number or name.");
        Map<String, Integer> colOf = new LinkedHashMap<>();   // field -> column
        mapping.forEach((col, field) -> {
            if (field == null || field.isBlank()) return;
            if (!BY_KEY.containsKey(field)) throw ApiException.rule("Unknown field \"" + field + "\".");
            if (colOf.put(field, col) != null) throw ApiException.rule(BY_KEY.get(field).label() + " is chosen for two columns: pick it for one only.");
        });
        if (!colOf.containsKey(matchBy)) throw ApiException.rule("Pick the sheet column that holds the " + key.label().toLowerCase(Locale.ROOT) + ": rows find people by it.");
        if (colOf.size() < 2) throw ApiException.rule("Pick at least one column to change besides the " + key.label().toLowerCase(Locale.ROOT) + ".");

        // everyone, indexed by the matching key
        List<Employee> all = employees.findAll();
        Map<String, List<Employee>> index = new HashMap<>();
        for (Employee e : all) for (String k : keysOf(e, matchBy)) index.computeIfAbsent(k, x -> new ArrayList<>()).add(e);
        // values that must stay unique (HR code, mobile, email): who holds each now
        Map<String, Map<String, Employee>> holders = new HashMap<>();
        for (String f : List.of("hr", "phone", "email")) {
            Map<String, Employee> m = new HashMap<>();
            for (Employee e : all) { String u = unique(f, BY_KEY.get(f).get().apply(e)); if (u != null) m.put(u, e); }
            holders.put(f, m);
        }

        List<FieldChange> changes = new ArrayList<>();
        List<ImportWarning> notFound = new ArrayList<>(), warnings = new ArrayList<>();
        Map<Long, Integer> seenAt = new HashMap<>();
        Map<Employee, List<String>> auditLines = new LinkedHashMap<>();
        int rowsRead = 0, matched = 0, kept = 0;
        String usedSheet;
        try (Workbook wb = WorkbookFactory.create(in)) {
            Sheet sheet = pick(wb, sheetName, fileName);
            usedSheet = sheet.getSheetName();
            int header = headerRow(sheet);
            for (int r = header + 1; r <= sheet.getLastRowNum(); r++) {
                Row x = sheet.getRow(r);
                if (blankRow(x)) continue;
                rowsRead++;
                int rowNo = r + 1;
                Object keyValue = read(key, x.getCell(colOf.get(matchBy)));
                if (keyValue == null) { warnings.add(new ImportWarning(rowNo, "No " + key.label().toLowerCase(Locale.ROOT) + " in this row - skipped.")); continue; }
                List<Employee> hits = index.getOrDefault(matchKey(matchBy, keyValue), List.of());
                if (hits.isEmpty()) { notFound.add(new ImportWarning(rowNo, key.label() + " " + keyValue + " - nobody in the system has it.")); continue; }
                if (hits.size() > 1) {
                    warnings.add(new ImportWarning(rowNo, hits.size() + " people match " + key.label().toLowerCase(Locale.ROOT) + " \"" + keyValue + "\" ("
                            + String.join(", ", hits.stream().map(Employee::getEmployeeId).toList()) + ") - skipped. Match by HR code instead."));
                    continue;
                }
                Employee e = hits.get(0);
                Integer earlier = seenAt.putIfAbsent(e.getId(), rowNo);
                if (earlier != null) { warnings.add(new ImportWarning(rowNo, who(e) + " was already updated from row " + earlier + " - this row is skipped.")); continue; }
                matched++;
                for (Map.Entry<String, Integer> m : colOf.entrySet()) {
                    if (m.getKey().equals(matchBy)) continue;
                    Field f = BY_KEY.get(m.getKey());
                    Cell cell = x.getCell(m.getValue());
                    Object v;
                    try { v = read(f, cell); }
                    catch (IllegalArgumentException bad) { warnings.add(new ImportWarning(rowNo, who(e) + ": " + f.label() + " " + bad.getMessage() + " - left as is.")); continue; }
                    if (v == null) continue;   // an empty cell never clears a value
                    // the team is its own permission: without it the column is read but not applied
                    if ("team".equals(f.key()) && !com.poms.security.Access.can(com.poms.domain.Permission.TEAMS)) {
                        if (!same(f.get().apply(e), v)) warnings.add(new ImportWarning(rowNo, who(e) + ": Team left as is (setting teams needs the \"Teams\" permission)."));
                        continue;
                    }
                    Object old = f.get().apply(e);
                    if (same(old, v)) continue;
                    if (onlyEmpty && old != null && !(old instanceof String s && s.isBlank())) { kept++; continue; }
                    String u = unique(f.key(), v);
                    if (u != null) {
                        Employee holder = holders.get(f.key()).get(u);
                        if (holder != null && !holder.getId().equals(e.getId())) {
                            warnings.add(new ImportWarning(rowNo, who(e) + ": " + f.label() + " " + v + " already belongs to " + who(holder) + " - left as is."));
                            continue;
                        }
                        holders.get(f.key()).put(u, e);
                    }
                    changes.add(new FieldChange(rowNo, e.getId(), e.getEmployeeId(), e.getFullName(), f.label(), show(old), show(v)));
                    auditLines.computeIfAbsent(e, k -> new ArrayList<>()).add(f.label() + ": " + (old == null ? "(empty)" : show(old)) + " → " + show(v));
                    if (apply) f.set().accept(e, v);
                }
            }
        } catch (IOException | RuntimeException ex) {
            if (ex instanceof ApiException a) throw a;
            throw unreadable(ex, fileName);
        }
        if (apply) {
            employees.flush();
            auditLines.forEach((e, lines) -> audit.record("PEOPLE_SHEET_UPDATE", "Employee", e.getId(), e.getEmployeeId(),
                    trim("From " + fileName + ": " + String.join("; ", lines), 2000)));
            audit.record("PEOPLE_SHEET_UPDATE", "Import", fileName, "Matched by " + key.label() + ": " + auditLines.size() + " people, " + changes.size() + " values changed");
        }
        return new PeopleUpdateReport(apply, usedSheet, matchBy, rowsRead, matched, auditLines.size(), changes.size(), kept, changes, notFound, warnings);
    }

    // ------------------------------------------------------------------ blank sheets

    /** A blank sheet with the headers the import accepts: kind "people" for updating people, otherwise the full HR tracking sheet. */
    public byte[] template(String kind) {
        boolean people = "people".equalsIgnoreCase(kind);
        // header, required, what goes in it, example
        List<String[]> cols = people ? List.of(
                new String[]{"HR Code", "One of these three", "The person's HR code, as in the system", "1947"},
                new String[]{"Mobile Number", "One of these three", "Mobile number (01xxxxxxxxx or +20…)", "01012345678"},
                new String[]{"Full Name", "One of these three", "Full name as in the system (or the new name, when matching by HR code / mobile)", "Ahmed Mohamed Ali"},
                new String[]{"Short Name", "", "", "Ahmed Ali"},
                new String[]{"Email Address", "", "", "ahmed.ali@example.com"},
                new String[]{"Title", "", "Job title without the level", "Java Developer"},
                new String[]{"Seniority", "", "Junior, Mid, Senior or your own level", "Senior"},
                new String[]{"Team", "", "", "Backend"},
                new String[]{"Recruiter", "", "", "Mona"},
                new String[]{"Notice Period", "", "", "1 month"},
                new String[]{"Salary", "", "Monthly salary, numbers only", "25000"},
                new String[]{"Position Budget", "", "Numbers only", "30000"},
                new String[]{"Contract End Date", "", "A date (yyyy-mm-dd)", "2027-06-30"},
                new String[]{"Years of Experience", "", "Whole number", "5"},
                new String[]{"Skills", "", "", "Java, Spring"},
                new String[]{"Notes", "", "", ""})
                : List.of(
                new String[]{"Status", "Yes", "Joined / Promoted (working), NP / Offer Accepted (joining later), Resigning, Resigned, Vacant / On Hold (open position), Closed", "Joined"},
                new String[]{"Project", "", "Project name; a PO belongs to the project most of its rows name", "E-Shop"},
                new String[]{"PO", "Yes", "PO number", "1600488773"},
                new String[]{"Line No.", "Yes", "PO line number", "10"},
                new String[]{"Line Item", "", "Line description", "Java Developer"},
                new String[]{"Unit Price (EGP)", "Yes", "Monthly price of the line; change EGP in the header to the PO's currency", "45000"},
                new String[]{"Title", "Yes", "Job title of the position", "Java Developer"},
                new String[]{"HR Code", "", "Empty for vacancies", "1947"},
                new String[]{"Full Name", "Yes (people)", "Empty for vacancies", "Ahmed Mohamed Ali"},
                new String[]{"Short Name", "", "", "Ahmed Ali"},
                new String[]{"Hired Date", "", "A date (yyyy-mm-dd)", "2025-01-15"},
                new String[]{"Phone Number", "", "", "01012345678"},
                new String[]{"Email Address", "", "", "ahmed.ali@example.com"},
                new String[]{"Team", "", "", "Backend"},
                new String[]{"Recruiter", "", "", "Mona"},
                new String[]{"Expected Salary", "", "Numbers only", "25000"},
                new String[]{"Position Budget", "", "Numbers only", "30000"},
                new String[]{"Notice Period", "", "", "1 month"},
                new String[]{"Contract End Date", "", "A date", "2026-01-14"},
                new String[]{"Last Working Day", "", "For Resigning / Resigned", ""},
                new String[]{"Resigned On", "", "Date the resignation was handed in", ""},
                new String[]{"Resignation Reason", "", "", ""},
                new String[]{"Replacing", "", "Name of the person this one replaces", ""},
                new String[]{"JID", "", "Job / requisition ID", ""},
                new String[]{"Comments", "", "", ""});
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Font bold = wb.createFont(); bold.setBold(true);
            Font white = wb.createFont(); white.setBold(true); white.setColor(IndexedColors.WHITE.getIndex());
            CellStyle head = wb.createCellStyle(); head.setFont(bold); head.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
            head.setFillPattern(FillPatternType.SOLID_FOREGROUND); head.setBorderBottom(BorderStyle.THIN);
            CellStyle must = wb.createCellStyle(); must.cloneStyleFrom(head); must.setFont(white); must.setFillForegroundColor(IndexedColors.DARK_TEAL.getIndex());
            CellStyle dateStyle = wb.createCellStyle(); dateStyle.setDataFormat(wb.getCreationHelper().createDataFormat().getFormat("yyyy-mm-dd"));
            CellStyle textStyle = wb.createCellStyle(); textStyle.setDataFormat(wb.getCreationHelper().createDataFormat().getFormat("@"));

            Sheet s = wb.createSheet(people ? "People" : "Tracking");
            Row hr = s.createRow(0);
            for (int i = 0; i < cols.size(); i++) {
                String[] c = cols.get(i);
                Cell cell = hr.createCell(i);
                cell.setCellValue(c[0]);
                cell.setCellStyle(c[1].isEmpty() ? head : must);
                s.setColumnWidth(i, Math.max(14, c[0].length() + 4) * 256);
                String h = c[0].toLowerCase(Locale.ROOT);
                // dates as dates; codes and mobiles as text so Excel keeps leading zeros
                CellStyle colStyle = h.contains("date") || h.contains("day") || h.contains("resigned on") ? dateStyle
                        : h.contains("code") || h.contains("phone") || h.contains("mobile") || h.equals("po") || h.startsWith("line no") ? textStyle : null;
                if (colStyle != null) s.setDefaultColumnStyle(i, colStyle);
            }
            s.createFreezePane(0, 1);
            if (!people) {   // Status as a drop-down
                DataValidationHelper dv = s.getDataValidationHelper();
                DataValidation v = dv.createValidation(dv.createExplicitListConstraint(new String[]{"Joined", "Promoted", "NP", "Offer Accepted", "Resigning", "Resigned", "Vacant", "On Hold", "Closed"}),
                        new CellRangeAddressList(1, 2000, 0, 0));
                v.setShowErrorBox(true);
                s.addValidationData(v);
            }

            Sheet help = wb.createSheet("How to fill");
            Row t = help.createRow(0);
            String[] heads = {"Column", "Required", "What to put", "Example"};
            for (int i = 0; i < heads.length; i++) { Cell c = t.createCell(i); c.setCellValue(heads[i]); c.setCellStyle(head); }
            for (int i = 0; i < cols.size(); i++) {
                Row r = help.createRow(i + 1);
                for (int j = 0; j < 4; j++) r.createCell(j).setCellValue(cols.get(i)[j]);
            }
            int n = cols.size() + 2;
            for (String line : people ? List.of(
                    "Fill one row per person. Rows find people by HR code, mobile number or full name: you choose which when importing.",
                    "Only the columns you pick when importing are changed. An empty cell never clears a value. Nobody is added or deleted.",
                    "You can also import your own sheet with other headers: you map its columns to fields on the import screen.")
                    : List.of(
                    "One row per position: a person on a PO line, or an open vacancy (Status Vacant / On Hold, no name).",
                    "Coloured headers are required. Column order doesn't matter; header names do.",
                    "Importing this sheet replaces all projects, POs, employees, vacancies and issued invoices in the system.")) {
                help.createRow(n++).createCell(0).setCellValue(line);
            }
            help.setColumnWidth(0, 24 * 256); help.setColumnWidth(1, 18 * 256); help.setColumnWidth(2, 90 * 256); help.setColumnWidth(3, 24 * 256);
            wb.write(out);
            return out.toByteArray();
        } catch (IOException ex) {
            throw new IllegalStateException(ex);
        }
    }

    // ------------------------------------------------------------------ helpers

    private static Sheet pick(Workbook wb, String sheetName, String fileName) {
        if (sheetName != null && !sheetName.isBlank()) {
            Sheet s = wb.getSheet(sheetName);
            if (s == null) throw ApiException.rule("There is no sheet \"" + sheetName + "\" in " + fileName + ".");
            return s;
        }
        for (Sheet s : wb) if (s.getPhysicalNumberOfRows() > 0) return s;
        throw ApiException.rule(fileName + " has no rows.");
    }

    /** The first row (of the first 15) with at least two text cells. */
    private static int headerRow(Sheet s) {
        for (int r = s.getFirstRowNum(); r <= Math.min(s.getLastRowNum(), s.getFirstRowNum() + 15); r++) {
            Row row = s.getRow(r);
            if (row == null) continue;
            int texts = 0;
            for (Cell c : row) if (c.getCellType() == CellType.STRING && !c.getStringCellValue().isBlank()) texts++;
            if (texts >= 2) return r;
        }
        throw ApiException.rule("No header row was found in sheet \"" + s.getSheetName() + "\": the first rows need column names.");
    }

    private static boolean blankRow(Row r) {
        if (r == null) return true;
        for (Cell c : r) if (ExcelImportService.text(c) != null) return false;
        return true;
    }

    private static String display(Cell c) {
        if (c == null) return null;
        if (c.getCellType() == CellType.NUMERIC && DateUtil.isCellDateFormatted(c)) {
            LocalDate d = ExcelImportService.date(c);
            return d == null ? null : d.toString();
        }
        return ExcelImportService.text(c);
    }

    /** The cell as the field's type; null when empty; IllegalArgumentException when it can't be read. */
    private static Object read(Field f, Cell c) {
        String text = ExcelImportService.text(c);
        if (text == null) return null;
        switch (f.type()) {
            case "number" -> {
                BigDecimal n = ExcelImportService.number(c);
                if (n == null) throw new IllegalArgumentException("\"" + text + "\" isn't a number");
                return n;
            }
            case "integer" -> {
                BigDecimal n = ExcelImportService.number(c);
                if (n == null || n.signum() < 0 || n.compareTo(BigDecimal.valueOf(80)) > 0) throw new IllegalArgumentException("\"" + text + "\" isn't a number of years");
                return n.intValue();
            }
            case "date" -> {
                LocalDate d = ExcelImportService.date(c);
                if (d == null) throw new IllegalArgumentException("\"" + text + "\" isn't a date");
                return d;
            }
            case "phone" -> {
                String p = ExcelImportService.phone(c);
                if (p == null) throw new IllegalArgumentException("\"" + text + "\" isn't a phone number");
                return p;
            }
            case "email" -> {
                if (!text.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) throw new IllegalArgumentException("\"" + text + "\" isn't a valid email");
                return text;
            }
            default -> {
                if (f.max() > 0 && text.length() > f.max()) throw new IllegalArgumentException("is longer than " + f.max() + " characters");
                return f.key().equals("hr") ? Normalizer.employeeId(text) : text;
            }
        }
    }

    /** Keys a person can be found by. Names: full and short name; mobiles: the national number, whatever the prefix. */
    private static List<String> keysOf(Employee e, String matchBy) {
        return switch (matchBy) {
            case "hr" -> e.getEmployeeId() == null ? List.of() : List.of(matchKey("hr", e.getEmployeeId()));
            case "phone" -> e.getPhone() == null ? List.of() : List.of(matchKey("phone", e.getPhone()));
            default -> {
                Set<String> k = new LinkedHashSet<>();
                if (e.getFullName() != null) k.add(matchKey("name", e.getFullName()));
                if (e.getShortName() != null) k.add(matchKey("name", e.getShortName()));
                yield new ArrayList<>(k);
            }
        };
    }

    private static String matchKey(String matchBy, Object v) {
        String s = String.valueOf(v).trim();
        return switch (matchBy) {
            case "hr" -> s.toUpperCase(Locale.ROOT);
            case "phone" -> phoneKey(s);
            default -> s.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        };
    }

    /** 01012345678, +201012345678 and 00201012345678 are the same mobile. */
    private static String phoneKey(String raw) {
        String d = raw.replaceAll("\\D", "");
        if (d.startsWith("00")) d = d.substring(2);
        if (d.length() == 12 && d.startsWith("20")) d = d.substring(2);
        return d.replaceFirst("^0+", "");
    }

    /** The value as it must be unique across people, or null for fields that needn't be. */
    private static String unique(String field, Object v) {
        if (v == null) return null;
        return switch (field) {
            case "hr" -> Normalizer.employeeId(v.toString());
            case "phone" -> Normalizer.phone(v.toString());
            case "email" -> Normalizer.email(v.toString());
            default -> null;
        };
    }

    private static boolean same(Object old, Object v) {
        if (old == null) return false;
        if (old instanceof BigDecimal a && v instanceof BigDecimal b) return a.compareTo(b) == 0;
        if (old instanceof String a && v instanceof String b) return a.trim().equalsIgnoreCase(b.trim()) && a.trim().equals(b.trim());
        return old.equals(v);
    }

    private static String show(Object v) {
        if (v == null) return null;
        if (v instanceof BigDecimal b) return b.stripTrailingZeros().toPlainString();
        return v.toString();
    }

    private static String who(Employee e) { return e.getFullName() + " (" + e.getEmployeeId() + ")"; }

    private static String trim(String s, int max) { return s.length() <= max ? s : s.substring(0, max - 1) + "…"; }

    private static ApiException unreadable(Exception ex, String fileName) {
        if (ex instanceof ApiException a) return a;
        return ApiException.rule("Couldn't read " + fileName + " as an Excel workbook (.xlsx): " + ex.getMessage());
    }
}
