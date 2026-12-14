package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.EmployeeRepository;
import com.poms.repository.PoAssignmentRepository;
import com.poms.web.dto.RenewalDtos.*;
import com.poms.web.dto.SettingsDtos.SettingsDto;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Upcoming contract renewals: who is due (contract end date, or the PO end date when none is recorded),
 * bulk renew, bulk "not renewed" (last working day, keeping or closing the PO position) and the SPOC renewal list PDF.
 * Bulk actions run person by person, so one failure doesn't undo the others; each row reports its own result.
 */
@Service
public class RenewalService {

    public static final String NO_SPOC = "No SPOC set";

    private final EmployeeRepository employees;
    private final PoAssignmentRepository assignments;
    private final EmployeeService employeeService;
    private final ClockService clock;
    private final SettingsService settings;
    private final AuditService audit;
    private final org.springframework.transaction.support.TransactionTemplate readTx;

    public RenewalService(EmployeeRepository employees, PoAssignmentRepository assignments, EmployeeService employeeService,
                          ClockService clock, SettingsService settings, AuditService audit,
                          org.springframework.transaction.PlatformTransactionManager txManager) {
        this.readTx = new org.springframework.transaction.support.TransactionTemplate(txManager);
        this.readTx.setReadOnly(true);
        this.employees = employees; this.assignments = assignments; this.employeeService = employeeService;
        this.clock = clock; this.settings = settings; this.audit = audit;
    }

    // ================================================================== list

    /**
     * Who is due in one calendar month (default: the current month).
     * type CONTRACT: contracts ending that month (by contract end date only).
     * type PO: people whose current PO ends that month, whatever their contract says.
     * overdueEarlier: still working, but the date passed before that month (listed instead when overdue = true).
     */
    @Transactional(readOnly = true)
    public RenewalList list(YearMonth month, String type, boolean overdue) {
        boolean po = "PO".equalsIgnoreCase(type);
        LocalDate today = clock.today();
        YearMonth m = month != null ? month : YearMonth.from(today);
        LocalDate from = m.atDay(1), to = m.atEndOfMonth();
        List<RenewalRow> all = allActive(today);
        java.util.function.Predicate<LocalDate> inMonth = d -> d != null && !d.isBefore(from) && !d.isAfter(to);
        List<RenewalRow> contracts = all.stream().filter(r -> inMonth.test(r.contractEndDate()))
                .map(r -> withDue(r, r.contractEndDate(), "CONTRACT", today)).toList();
        List<RenewalRow> poEnding = all.stream().filter(r -> inMonth.test(r.poEndDate()))
                .map(r -> withDue(r, r.poEndDate(), "PO_END", today)).toList();
        java.util.function.Predicate<LocalDate> earlier = d -> d != null && d.isBefore(from) && d.isBefore(today);
        List<RenewalRow> late = all.stream().filter(r -> earlier.test(po ? r.poEndDate() : r.contractEndDate()))
                .map(r -> po ? withDue(r, r.poEndDate(), "PO_END", today) : withDue(r, r.contractEndDate(), "CONTRACT", today)).toList();
        List<RenewalRow> rows = (overdue ? late : po ? poEnding : contracts).stream()
                .sorted(Comparator.comparing(RenewalRow::dueDate).thenComparing(RenewalRow::fullName)).toList();
        int withoutDate = (int) all.stream().filter(r -> r.contractEndDate() == null).count();
        int activeContracts = (int) all.stream().filter(r -> r.contractEndDate() != null && !r.contractEndDate().isBefore(today)).count();
        return new RenewalList(today, m.toString(), po ? "PO" : "CONTRACT", overdue, rows, withoutDate, contracts.size(), poEnding.size(),
                late.size(), activeContracts, all.size());
    }

    private static RenewalRow withDue(RenewalRow r, LocalDate due, String source, LocalDate today) {
        return new RenewalRow(r.id(), r.hrCode(), r.fullName(), r.role(), r.team(), r.projectName(), r.poNumber(), r.lineNumber(),
                r.lineDescription(), r.lineItemId(), r.poEndDate(), r.contractEndDate(), due, source,
                ChronoUnit.DAYS.between(today, due), r.spocName(), r.spocEmail());
    }

    /**
     * Sets the contract end date from the hire date (one-year contracts renewed yearly) for everyone still working
     * who has none. Dates already recorded are never changed.
     */
    @Transactional
    public FillResult fillContractDates() {
        LocalDate today = clock.today();
        int filled = 0;
        for (Employee e : employees.findAll()) {
            if (e.getContractEndDate() != null || e.getStatus() == EmployeeStatus.RESIGNED || e.getHireDate() == null) continue;
            e.setContractEndDate(EmployeeService.defaultContractEnd(e.getHireDate(), today));
            filled++;
        }
        if (filled > 0) audit.record("CONTRACT_DATES_FILLED", "Employee", "contract end dates",
                filled + " contract end date(s) set from hire dates (one year from joining, renewed yearly)");
        return new FillResult(filled);
    }

    /** Every HIRED employee (people already leaving are not up for renewal), with their due date. */
    private List<RenewalRow> allActive(LocalDate today) {
        Map<Long, PoAssignment> current = assignments.findAllWithDetails().stream().filter(PoAssignment::isActive)
                .collect(Collectors.toMap(a -> a.getEmployee().getId(), a -> a, (a, b) -> a));
        return employees.findAll().stream().filter(e -> e.getStatus() == EmployeeStatus.HIRED)
                .map(e -> row(e, current.get(e.getId()), today)).toList();
    }

    private static RenewalRow row(Employee e, PoAssignment a, LocalDate today) {
        PoLineItem li = a == null ? null : a.getLineItem();
        PurchaseOrder po = li == null ? null : li.getPurchaseOrder();
        LocalDate poEnd = po == null ? null : po.getEndDate();
        LocalDate due = e.getContractEndDate() != null ? e.getContractEndDate() : poEnd;
        String source = e.getContractEndDate() != null ? "CONTRACT" : poEnd != null ? "PO_END" : null;
        return new RenewalRow(e.getId(), e.getEmployeeId(), e.getFullName(), e.getRole(), e.getTeam(),
                a == null ? null : a.effectiveProject().getName(), po == null ? null : po.getPoNumber(),
                li == null ? null : li.getLineNumber(), li == null ? null : li.getDescription(), li == null ? null : li.getId(),
                poEnd, e.getContractEndDate(), due, source, due == null ? 0 : ChronoUnit.DAYS.between(today, due),
                po == null ? null : EmployeeService.blankToNull(po.getSpocName()),
                po == null ? null : EmployeeService.blankToNull(po.getSpocEmail()));
    }

    /** Rows for the given people (contract end as the due date, PO end when none). Needs a transaction. */
    Map<Long, RenewalRow> rowsFor(Collection<Long> ids) {
        LocalDate today = clock.today();
        Set<Long> wanted = new HashSet<>(ids);
        Map<Long, PoAssignment> current = assignments.findAllWithDetails().stream().filter(PoAssignment::isActive)
                .filter(a -> wanted.contains(a.getEmployee().getId()))
                .collect(Collectors.toMap(a -> a.getEmployee().getId(), a -> a, (a, b) -> a));
        Map<Long, RenewalRow> out = new LinkedHashMap<>();
        for (Employee e : employees.findAllById(wanted)) out.put(e.getId(), row(e, current.get(e.getId()), today));
        return out;
    }

    // ================================================================== bulk actions

    public BulkResult renew(RenewRequest req) {
        if (req == null || req.employeeIds() == null || req.employeeIds().isEmpty())
            throw ApiException.rule("Select at least one person to renew.");
        boolean byMonths = req.months() != null;
        if (byMonths && (req.months() < 1 || req.months() > 60))
            throw ApiException.rule("Invalid renewal period.", Map.of("months", "Renew for 1 to 60 months."));
        if (!byMonths && req.newEndDate() == null)
            throw ApiException.rule("Choose the new contract end date or a number of months.", Map.of("newEndDate", "Required."));
        Map<Long, RenewalRow> rows = rowsForReadOnly(req.employeeIds());
        List<BulkRowResult> results = new ArrayList<>();
        for (Long id : new LinkedHashSet<>(req.employeeIds())) {
            RenewalRow r = rows.get(id);
            if (r == null) { results.add(new BulkRowResult(id, null, null, false, "Employee not found.")); continue; }
            try {
                LocalDate base = r.dueDate() != null ? r.dueDate() : clock.today();
                LocalDate newEnd = byMonths ? base.plusMonths(req.months()) : req.newEndDate();
                results.add(new BulkRowResult(id, r.hrCode(), r.fullName(), true, employeeService.renewContract(id, newEnd)));
            } catch (ApiException ex) {
                results.add(new BulkRowResult(id, r.hrCode(), r.fullName(), false, message(ex)));
            }
        }
        return result(results);
    }

    public BulkResult terminate(TerminateRequest req) {
        if (req == null || req.items() == null || req.items().isEmpty())
            throw ApiException.rule("Select at least one person.");
        Map<Long, RenewalRow> rows = rowsForReadOnly(req.items().stream().map(TerminateItem::employeeId).toList());
        List<BulkRowResult> results = new ArrayList<>();
        for (TerminateItem item : req.items()) {
            RenewalRow r = rows.get(item.employeeId());
            if (r == null) { results.add(new BulkRowResult(item.employeeId(), null, null, false, "Employee not found.")); continue; }
            LocalDate lwd = item.lastWorkingDay() != null ? item.lastWorkingDay() : r.dueDate();
            if (lwd == null) {
                results.add(new BulkRowResult(r.id(), r.hrCode(), r.fullName(), false, "No contract end date: choose the last working day."));
                continue;
            }
            try {
                employeeService.endContract(r.id(), lwd, item.keepPosition(), item.reason());
                String where = r.poNumber() == null ? "the PO" : r.poNumber() + " / line " + r.lineNumber();
                String what = item.keepPosition()
                        ? "position kept: vacancy open on " + where + " from " + lwd.plusDays(1)
                        : "position closed: slot on " + where + " released after that day";
                results.add(new BulkRowResult(r.id(), r.hrCode(), r.fullName(), true, "Last working day " + lwd + "; " + what + "."));
            } catch (ApiException ex) {
                results.add(new BulkRowResult(r.id(), r.hrCode(), r.fullName(), false, message(ex)));
            }
        }
        return result(results);
    }


    private Map<Long, RenewalRow> rowsForReadOnly(Collection<Long> ids) { return readTx.execute(st -> rowsFor(ids)); }

    private static String message(ApiException ex) {
        if (ex.getFieldErrors() != null && !ex.getFieldErrors().isEmpty()) return ex.getFieldErrors().values().iterator().next();
        return ex.getMessage();
    }

    private static BulkResult result(List<BulkRowResult> results) {
        int ok = (int) results.stream().filter(BulkRowResult::ok).count();
        return new BulkResult(ok, results.size() - ok, results);
    }

    // ================================================================== SPOC renewal list PDF

    private static final float W = PDRectangle.A4.getWidth(), H = PDRectangle.A4.getHeight(), M = 40;
    private static final Color NAVY = new Color(0x0A, 0x22, 0x40), GREY = new Color(0x64, 0x74, 0x8B),
            LINE = new Color(0xE2, 0xE8, 0xF0), HEAD_BG = new Color(0xF1, 0xF5, 0xF9);
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH);
    private static final String[] COLS = {"#", "Project", "Candidate name", "HR code", "Job title", "Team", "Renewal date"};
    private static final float[] WIDTHS = {20, 82, 118, 58, 100, 72, 65};   // = W - 2M (515)

    /**
     * One section per SPOC (each starts on a new page): "Contract renewal list - for SPOC x" followed by
     * project, candidate name, HR code, job title, team and renewal date (the current contract end, or PO end).
     *
     * @param spocOverride optional heading name used instead of the PO's SPOC (all people go in one section)
     */
    @Transactional(readOnly = true)
    public byte[] pdf(List<Long> ids, String spocOverride) {
        if (ids == null || ids.isEmpty()) throw ApiException.rule("Select at least one person for the list.");
        List<RenewalRow> rows = new ArrayList<>(rowsFor(ids).values());
        if (rows.isEmpty()) throw ApiException.rule("None of the selected people were found.");
        String override = EmployeeService.blankToNull(spocOverride);
        Map<String, List<RenewalRow>> bySpoc = new TreeMap<>((a, b) -> a.equals(b) ? 0 : a.equals(NO_SPOC) ? 1 : b.equals(NO_SPOC) ? -1 : a.compareToIgnoreCase(b));
        for (RenewalRow r : rows)
            bySpoc.computeIfAbsent(override != null ? override : r.spocName() != null ? r.spocName() : NO_SPOC, k -> new ArrayList<>()).add(r);
        bySpoc.values().forEach(l -> l.sort(Comparator.comparing((RenewalRow r) -> nz(r.projectName())).thenComparing(r -> nz(r.fullName()))));

        SettingsDto s = settings.get();
        try (PDDocument doc = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Pdf p = new Pdf(doc, s);
            for (var group : bySpoc.entrySet()) {
                String email = override != null ? null : group.getValue().stream().map(RenewalRow::spocEmail)
                        .filter(Objects::nonNull).findFirst().orElse(null);
                p.section(group.getKey(), email, group.getValue());
            }
            p.finish();
            doc.save(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private final class Pdf {
        final PDDocument doc; final SettingsDto s;
        final PDFont regular = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
        final PDFont bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);
        PDPageContentStream cs; float y; String spoc;
        PDImageXObject logoImage; boolean logoLoaded;
        final List<PDPage> pages = new ArrayList<>();

        Pdf(PDDocument doc, SettingsDto s) { this.doc = doc; this.s = s; }

        void section(String spocName, String spocEmail, List<RenewalRow> rows) throws IOException {
            spoc = spocName;
            newPage();
            put("Contract renewal list", bold, 18, M, y, NAVY); y -= 24;
            put("For SPOC: " + spocName, bold, 13, M, y, NAVY); y -= 16;
            if (spocEmail != null) { put(spocEmail, regular, 9.5f, M, y, GREY); y -= 14; }
            Set<String> projects = rows.stream().map(RenewalRow::projectName).filter(Objects::nonNull).collect(Collectors.toCollection(TreeSet::new));
            put((projects.size() == 1 ? "Project: " : "Projects: ") + (projects.isEmpty() ? "-" : String.join(", ", projects)),
                    regular, 9.5f, M, y, GREY); y -= 14;
            put(rows.size() + (rows.size() == 1 ? " candidate" : " candidates") + " to be renewed  |  Prepared " + D.format(clock.today()),
                    regular, 9.5f, M, y, GREY); y -= 20;
            header();
            int n = 1;
            for (RenewalRow r : rows) {
                String[] cells = {String.valueOf(n++), nz(r.projectName()), nz(r.fullName()), nz(r.hrCode()), nz(r.role()), nz(r.team()),
                        r.dueDate() == null ? "" : D.format(r.dueDate())};
                List<List<String>> wrapped = new ArrayList<>();
                int linesNeeded = 1;
                for (int i = 0; i < cells.length; i++) {
                    List<String> w = wrap(cells[i], regular, 9, WIDTHS[i] - 8);
                    wrapped.add(w); linesNeeded = Math.max(linesNeeded, w.size());
                }
                float h = 8 + linesNeeded * 11;
                if (y - h < M + 40) { newPage(); put("For SPOC: " + spocName + " (continued)", bold, 11, M, y, NAVY); y -= 18; header(); }
                float x = M;
                for (int i = 0; i < cells.length; i++) {
                    float ty = y - 12;
                    for (String l : wrapped.get(i)) { put(l, regular, 9, x + 4, ty, Color.BLACK); ty -= 11; }
                    x += WIDTHS[i];
                }
                y -= h;
                cs.setStrokingColor(LINE); cs.setLineWidth(0.5f); cs.moveTo(M, y); cs.lineTo(W - M, y); cs.stroke();
            }
            y -= 32;
            if (y < M + 8) { newPage(); }
            put("Approved by: ______________________________", regular, 10, M, y, NAVY);
            put("Date: ______________", regular, 10, M + 330, y, NAVY);
        }

        void header() throws IOException {
            cs.setNonStrokingColor(HEAD_BG); cs.addRect(M, y - 18, W - 2 * M, 18); cs.fill();
            float x = M;
            for (int i = 0; i < COLS.length; i++) { put(COLS[i], bold, 9, x + 4, y - 12.5f, NAVY); x += WIDTHS[i]; }
            y -= 18;
        }

        void newPage() throws IOException {
            if (cs != null) cs.close();
            PDPage page = new PDPage(PDRectangle.A4);
            doc.addPage(page); pages.add(page);
            cs = new PDPageContentStream(doc, page);
            y = H - M;
            if (!logoLoaded) { logoImage = logo(); logoLoaded = true; }   // embedded once, reused on every page
            PDImageXObject logo = logoImage;
            float top = y;
            if (logo != null) {
                float h = 30, w = logo.getWidth() * h / logo.getHeight();
                if (w > 110) { w = 110; h = logo.getHeight() * w / logo.getWidth(); }
                cs.drawImage(logo, W - M - w, top - h, w, h);
            }
            put(nz(s.companyName()), bold, 11, M, top - 11, NAVY);
            y = top - 44;
            cs.setStrokingColor(LINE); cs.setLineWidth(0.8f); cs.moveTo(M, y + 10); cs.lineTo(W - M, y + 10); cs.stroke();
            y -= 12;
        }

        void finish() throws IOException {
            if (cs != null) cs.close();
            int total = pages.size();
            for (int i = 0; i < total; i++) {
                try (PDPageContentStream c = new PDPageContentStream(doc, pages.get(i), PDPageContentStream.AppendMode.APPEND, true)) {
                    cs = c;
                    String t = "Page " + (i + 1) + " of " + total;
                    put(t, regular, 8, W - M - width(t, regular, 8), M - 18, GREY);
                    put("Contract renewal list", regular, 8, M, M - 18, GREY);
                }
            }
        }

        PDImageXObject logo() {
            String url = s.logoDataUrl();
            if (url == null || !url.startsWith("data:image/")) return null;
            try {
                return PDImageXObject.createFromByteArray(doc, Base64.getDecoder().decode(url.substring(url.indexOf(',') + 1)), "logo");
            } catch (Exception e) { return null; }
        }

        void put(String t, PDFont f, float size, float x, float y, Color c) throws IOException {
            if (t == null || t.isEmpty()) return;
            cs.beginText(); cs.setFont(f, size); cs.setNonStrokingColor(c); cs.newLineAtOffset(x, y);
            cs.showText(safe(t, f)); cs.endText();
        }

        float width(String t, PDFont f, float size) {
            try { return f.getStringWidth(safe(t, f)) / 1000f * size; } catch (IOException e) { return t.length() * size * 0.5f; }
        }

        List<String> wrap(String text, PDFont f, float size, float maxW) {
            List<String> out = new ArrayList<>();
            if (text == null || text.isBlank()) { out.add(""); return out; }
            StringBuilder line = new StringBuilder();
            for (String word : text.trim().split("\\s+")) {
                String candidate = line.isEmpty() ? word : line + " " + word;
                if (width(candidate, f, size) <= maxW) { line.setLength(0); line.append(candidate); continue; }
                if (!line.isEmpty()) { out.add(line.toString()); line.setLength(0); }
                String rest = word;
                while (width(rest, f, size) > maxW && rest.length() > 1) {
                    int k = rest.length() - 1;
                    while (k > 1 && width(rest.substring(0, k), f, size) > maxW) k--;
                    out.add(rest.substring(0, k)); rest = rest.substring(k);
                }
                line.append(rest);
            }
            if (!line.isEmpty()) out.add(line.toString());
            return out;
        }
    }

    /** Standard PDF fonts only cover Western characters: replace anything else so rendering never fails. */
    private static String safe(String t, PDFont f) {
        StringBuilder sb = new StringBuilder(t.length());
        for (int i = 0; i < t.length(); ) {
            int cp = t.codePointAt(i);
            String ch = new String(Character.toChars(cp));
            i += Character.charCount(cp);
            if (cp < 32) { sb.append(' '); continue; }
            try { f.encode(ch); sb.append(ch); } catch (Exception e) { sb.append('?'); }
        }
        return sb.toString();
    }

    private static String nz(String s) { return s == null ? "" : s; }
}
