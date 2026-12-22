package com.poms.service;

import com.poms.domain.Employee;
import com.poms.repository.EmployeeRepository;
import com.poms.web.dto.InvoiceDtos.InvoiceLineDto;
import com.poms.web.dto.InvoiceDtos.InvoicePreview;
import com.poms.web.dto.InvoiceDtos.WaitingLine;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.ss.util.CellReference;
import org.apache.poi.ss.util.WorkbookUtil;
import org.apache.poi.xssf.usermodel.XSSFCellStyle;
import org.apache.poi.xssf.usermodel.XSSFColor;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.Month;
import java.time.format.TextStyle;
import java.util.*;

/**
 * Invoice as a client billing sheet: one worksheet per PO, named like "Vf-Oct.26 1600526730".
 * Company name and billing month on top, then
 * PO No. | Item no. | Name | Short Name | HR-Code | Position | Joining Date | Working Days | Net Monthly Pay | Net Pay For The Period,
 * with the currency under the two pay headers, and a total under the last column.
 */
@Service
public class InvoiceSheetService {

    private static final String[] HEADERS = {"PO No.", "Item no.", "Name", "Short Name", "HR-Code", "Position",
            "Joining Date", "Working Days", "Net Monthly Pay", "Net Pay For The Period"};
    private static final int[] WIDTHS = {12, 8, 24, 16, 10, 28, 12, 10, 19, 19}; // characters
    private static final byte[] HEAD_BLUE = {(byte) 0xC5, (byte) 0xE6, (byte) 0xF5};
    private static final int HEAD_ROW = 3;
    /** Row colours for adjustments: one-off (light orange) and ongoing (light purple). */
    static final byte[] ONE_OFF_FILL = {(byte) 0xFC, (byte) 0xE4, (byte) 0xD6};
    static final byte[] ONGOING_FILL = {(byte) 0xE4, (byte) 0xDF, (byte) 0xEC};
    /** One-time rewards: highlighted in yellow. */
    static final byte[] REWARD_FILL = {(byte) 0xFF, (byte) 0xF2, (byte) 0x99};
    static final String REWARD = "REWARD";

    static byte[] tintOf(String adjustment) {
        if (REWARD.equals(adjustment)) return REWARD_FILL;
        if (InvoiceLineDto.ONE_OFF.equals(adjustment)) return ONE_OFF_FILL;
        if (InvoiceLineDto.ONGOING.equals(adjustment)) return ONGOING_FILL;
        return null;
    }

    private final SettingsService settings;
    private final EmployeeRepository employees;
    private final com.poms.repository.PurchaseOrderRepository purchaseOrders;

    public InvoiceSheetService(SettingsService settings, EmployeeRepository employees, com.poms.repository.PurchaseOrderRepository purchaseOrders) {
        this.settings = settings; this.employees = employees; this.purchaseOrders = purchaseOrders;
    }

    @Transactional(readOnly = true)
    public byte[] xlsx(InvoicePreview p) {
        // lines grouped by PO, in the invoice's order
        Map<String, List<InvoiceLineDto>> byPo = new LinkedHashMap<>();
        for (InvoiceLineDto l : p.lines()) byPo.computeIfAbsent(l.poNumber(), k -> new ArrayList<>()).add(l);
        if (byPo.isEmpty() && p.poNumber() != null) byPo.put(p.poNumber(), List.of());
        if (byPo.isEmpty()) byPo.put("", List.of());
        return build(p, byPo, null);
    }

    /**
     * The same sheet for the people working in the month without a PO, at their temporary unit price: one worksheet per
     * project, "Pending" as the PO number. Someone without a price has empty pay cells. Not an invoice, and says so.
     */
    @Transactional(readOnly = true)
    public byte[] waitingXlsx(InvoicePreview p) {
        Map<String, List<InvoiceLineDto>> byProject = new LinkedHashMap<>();
        for (WaitingLine w : p.waiting()) {
            if (w.poEnded() != null) continue;   // still to be confirmed: not waiting for a PO yet
            if (w.activeDays() == 0) continue;   // days of earlier months are on those months' sheets
            byProject.computeIfAbsent(w.projectName() == null ? "No project" : w.projectName(), k -> new ArrayList<>())
                    .add(new InvoiceLineDto("Pending", w.projectName(), "", w.role(), w.employeeId(), w.employeeName(), w.periodFrom(), w.periodTo(),
                            w.activeDays(), w.totalDays(), w.monthlyRate(), w.amount(), w.activeDays() < w.totalDays(), null, w.currency(), "SERVICE", null));
        }
        if (byProject.isEmpty())
            throw com.poms.common.ApiException.rule("Nobody worked without a PO in this month.");
        return build(p, byProject, "PO pending: expected amounts, not an invoice");
    }

    /** One worksheet per group (PO number or project name); footnote: a line under the table, or null. */
    private byte[] build(InvoicePreview p, Map<String, List<InvoiceLineDto>> groups, String footnote) {
        String company = settings.get().billingName();
        LocalDate monthEnd = p.periodEnd() != null ? p.periodEnd() : LocalDate.of(p.year(), p.month(), 1).withDayOfMonth(LocalDate.of(p.year(), p.month(), 1).lengthOfMonth());

        Map<String, Optional<Employee>> people = new HashMap<>();
        Map<String, Map<String, BigDecimal>> rates = new HashMap<>(); // PO number -> line number -> monthly price

        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Styles st = new Styles(wb);
            FormulaEvaluator evaluator = wb.getCreationHelper().createFormulaEvaluator();
            Set<String> sheetNames = new HashSet<>();
            String monthTag = "Vf-" + Month.of(p.month()).getDisplayName(TextStyle.SHORT, Locale.ENGLISH) + "." + String.format("%02d", p.year() % 100);

            for (Map.Entry<String, List<InvoiceLineDto>> e : groups.entrySet()) {
                String group = e.getKey();
                List<InvoiceLineDto> lines = e.getValue();
                String cur = lines.stream().map(InvoiceLineDto::currency).filter(Objects::nonNull).findFirst()
                        .orElse(p.currency() == null || "MIXED".equals(p.currency()) ? "" : p.currency());
                Sheet sh = wb.createSheet(uniqueName(sheetNames, (monthTag + " " + group).trim()));
                CellStyle money = st.money(cur), moneyTotal = st.moneyTotal(cur);
                for (int c = 0; c < WIDTHS.length; c++) sh.setColumnWidth(c, WIDTHS[c] * 256);

                // title: company name over the middle columns, then "Month" + last day of the month
                Row r0 = sh.createRow(0);
                put(r0, 1, company, st.title);
                sh.addMergedRegion(new CellRangeAddress(0, 0, 1, 5));
                Row r1 = sh.createRow(1);
                put(r1, 0, "Month", st.boldLeft);
                Cell md = r1.createCell(1);
                md.setCellValue(monthEnd);
                md.setCellStyle(st.longDate);
                sh.addMergedRegion(new CellRangeAddress(1, 1, 1, 3));

                // two-row header: currency under the pay columns, every other header spans both rows
                Row h1 = sh.createRow(HEAD_ROW), h2 = sh.createRow(HEAD_ROW + 1);
                h1.setHeightInPoints(30);
                h2.setHeightInPoints(13);
                for (int c = 0; c < HEADERS.length; c++) {
                    put(h1, c, HEADERS[c], st.header);
                    boolean pay = c >= 8;
                    put(h2, c, pay ? cur : "", pay ? st.subHeader : st.header);
                    if (!pay) sh.addMergedRegion(new CellRangeAddress(HEAD_ROW, HEAD_ROW + 1, c, c));
                }

                int r = HEAD_ROW + 2;
                int first = r;
                Set<String> adjusted = new LinkedHashSet<>();
                for (InvoiceLineDto l : lines) {
                    Employee emp = people.computeIfAbsent(nz(l.employeeId()),
                            id -> id.isEmpty() ? Optional.empty() : employees.findByEmployeeIdIgnoreCase(id)).orElse(null);
                    boolean reward = l.reward();
                    Row x = sh.createRow(r++);
                    x.setHeightInPoints(16);
                    put(x, 0, l.poNumber(), st.center);
                    number(x, 1, l.lineNumber(), st.center);
                    put(x, 2, l.employeeName(), st.center);
                    put(x, 3, shortName(emp, l.employeeName()), st.left);
                    number(x, 4, l.employeeId(), st.center);
                    // the PO line item is what the client bills against (rewards too: they are paid from a line item);
                    // the job title only when the line has no description
                    String position = !nz(l.lineDescription()).isBlank() ? l.lineDescription()
                            : reward ? "One-time reward" : emp != null && emp.getRole() != null ? emp.getRole() : "";
                    put(x, 5, position, st.small);
                    Cell jd = x.createCell(6);
                    if (emp != null && emp.getHireDate() != null) jd.setCellValue(emp.getHireDate());
                    jd.setCellStyle(st.date);
                    Cell wd = x.createCell(7);
                    if (!reward) wd.setCellValue(l.activeDays());
                    wd.setCellStyle(st.right);
                    Cell mp = x.createCell(8);
                    // a reward is paid from a PO line item: show that line's own monthly price here, the reward under "for the period"
                    BigDecimal monthly = reward ? lineRate(rates, l.poNumber(), l.lineNumber()) : l.monthlyRate();
                    if (monthly != null) mp.setCellValue(monthly.doubleValue());
                    mp.setCellStyle(money);
                    Cell np = x.createCell(9);
                    if (l.amount() != null) np.setCellValue(l.amount().doubleValue());
                    else if (footnote == null) np.setCellValue(0);
                    np.setCellStyle(money);
                    // one-time rewards are highlighted; adjustments (cost splits) are coloured, one-off and ongoing each their own colour
                    String kind = reward ? REWARD : l.adjustment();
                    byte[] tint = tintOf(kind);
                    if (tint != null) {
                        for (int c = 0; c < HEADERS.length; c++) x.getCell(c).setCellStyle(st.tinted(x.getCell(c).getCellStyle(), tint));
                        adjusted.add(kind);
                    }
                }

                // total under the last column: a SUM formula that also carries its result, so the total
                // shows in previews and viewers that don't recalculate (Protected View, Outlook, web viewers)
                Row t = sh.createRow(r);
                put(t, 8, "Total", st.totalLabel);
                Cell total = t.createCell(9);
                if (lines.isEmpty()) total.setCellValue(0);
                else {
                    String col = CellReference.convertNumToColString(9);
                    total.setCellFormula("SUM(" + col + (first + 1) + ":" + col + r + ")");
                    evaluator.evaluateFormulaCell(total);
                }
                total.setCellStyle(moneyTotal);

                // key to the colours, under the table, only for the colours the sheet uses
                int k = r + 2;
                for (String kind : List.of(REWARD, InvoiceLineDto.ONE_OFF, InvoiceLineDto.ONGOING)) {
                    if (!adjusted.contains(kind)) continue;
                    Row kr = sh.createRow(k++);
                    put(kr, 0, "", st.tinted(st.center, tintOf(kind)));
                    put(kr, 1, switch (kind) {
                        case REWARD -> "One-time reward, billed on the PO line item shown";
                        case InvoiceLineDto.ONE_OFF -> "One-off adjustment: cost split for this month only";
                        default -> "Ongoing adjustment: cost split for a period of months";
                    }, st.plainLeft);
                }

                if (footnote != null) put(sh.createRow(k), 0, footnote, st.plainLeft);

                sh.createFreezePane(0, HEAD_ROW + 2);
                sh.getPrintSetup().setLandscape(true);
                sh.setFitToPage(true);
                sh.getPrintSetup().setFitWidth((short) 1);
                sh.getPrintSetup().setFitHeight((short) 0);
                sh.setRepeatingRows(new CellRangeAddress(HEAD_ROW, HEAD_ROW + 1, 0, HEADERS.length - 1));
            }
            wb.setForceFormulaRecalculation(true);
            wb.write(out);
            return out.toByteArray();
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
    }

    /** The monthly price of a PO line item (looked up once per PO); null when the PO or line no longer exists. */
    private BigDecimal lineRate(Map<String, Map<String, BigDecimal>> cache, String poNumber, String lineNumber) {
        if (poNumber == null || lineNumber == null) return null;
        return cache.computeIfAbsent(poNumber, po -> purchaseOrders.findByPoNumberIgnoreCase(po)
                .map(o -> {
                    Map<String, BigDecimal> m = new HashMap<>();
                    o.getLineItems().forEach(li -> m.put(li.getLineNumber(), li.getMonthlyRate()));
                    return m;
                }).orElse(Map.of())).get(lineNumber);
    }

    /** The stored short name, else "Last, First" from the full name. */
    static String shortName(Employee e, String fullName) {
        if (e != null && e.getShortName() != null && !e.getShortName().isBlank()) return e.getShortName();
        String n = nz(fullName).trim();
        String[] parts = n.split("\\s+");
        if (parts.length < 2) return n;
        return parts[parts.length - 1] + ", " + parts[0];
    }

    private static String uniqueName(Set<String> used, String wanted) {
        String base = WorkbookUtil.createSafeSheetName(wanted.isBlank() ? "Invoice" : wanted);
        String name = base;
        for (int i = 2; !used.add(name.toLowerCase(Locale.ROOT)); i++) {
            String suffix = " (" + i + ")";
            name = base.substring(0, Math.min(base.length(), 31 - suffix.length())) + suffix;
        }
        return name;
    }

    private static void put(Row row, int col, String v, CellStyle style) {
        Cell c = row.createCell(col);
        c.setCellValue(nz(v));
        c.setCellStyle(style);
    }

    /** Numbers like HR codes and line numbers are stored as numbers when they are plain digits (as Excel would). */
    private static void number(Row row, int col, String v, CellStyle style) {
        Cell c = row.createCell(col);
        String s = nz(v).trim();
        if (s.matches("\\d{1,15}")) c.setCellValue(Double.parseDouble(s)); else c.setCellValue(s);
        c.setCellStyle(style);
    }

    private static String nz(String s) { return s == null ? "" : s; }

    private static final class Styles {
        final XSSFWorkbook wb;
        final CellStyle title, boldLeft, longDate, header, subHeader, center, left, small, right, date, plainLeft, totalLabel;
        final Map<String, CellStyle> money = new HashMap<>(), moneyTotal = new HashMap<>();
        final Map<String, CellStyle> tints = new HashMap<>();

        /** The same style with a solid fill colour (made once per style and colour). */
        CellStyle tinted(CellStyle base, byte[] rgb) {
            return tints.computeIfAbsent(base.getIndex() + ":" + Arrays.toString(rgb), k -> {
                XSSFCellStyle s = wb.createCellStyle();
                s.cloneStyleFrom(base);
                s.setFillForegroundColor(new XSSFColor(rgb, null));
                s.setFillPattern(FillPatternType.SOLID_FOREGROUND);
                return s;
            });
        }
        final Font plain, bold;

        Styles(XSSFWorkbook wb) {
            this.wb = wb;
            DataFormat df = wb.createDataFormat();
            plain = wb.createFont(); plain.setFontHeightInPoints((short) 10);
            bold = wb.createFont(); bold.setBold(true); bold.setFontHeightInPoints((short) 10);
            Font titleFont = wb.createFont(); titleFont.setBold(true); titleFont.setFontHeightInPoints((short) 11);
            Font smallFont = wb.createFont(); smallFont.setFontHeightInPoints((short) 8);
            Font tiny = wb.createFont(); tiny.setFontHeightInPoints((short) 7);

            title = style(titleFont, HorizontalAlignment.CENTER, false);
            boldLeft = style(bold, HorizontalAlignment.LEFT, false);
            totalLabel = style(bold, HorizontalAlignment.RIGHT, false);
            longDate = style(bold, HorizontalAlignment.LEFT, false);
            longDate.setDataFormat(df.getFormat("dddd, mmmm d, yyyy"));

            XSSFCellStyle h = (XSSFCellStyle) style(plain, HorizontalAlignment.CENTER, true);
            h.setFillForegroundColor(new XSSFColor(HEAD_BLUE, null));
            h.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            h.setWrapText(true);
            header = h;
            XSSFCellStyle sh = (XSSFCellStyle) style(tiny, HorizontalAlignment.CENTER, true);
            sh.setFillForegroundColor(new XSSFColor(HEAD_BLUE, null));
            sh.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            subHeader = sh;

            center = style(plain, HorizontalAlignment.CENTER, true);
            left = style(plain, HorizontalAlignment.LEFT, true);
            plainLeft = style(plain, HorizontalAlignment.LEFT, false);
            small = style(smallFont, HorizontalAlignment.CENTER, true);
            right = style(plain, HorizontalAlignment.RIGHT, true);
            date = style(plain, HorizontalAlignment.CENTER, true);
            date.setDataFormat(df.getFormat("m/d/yyyy"));
        }

        /** Accounting layout: currency on the left of the cell, amount on the right. */
        CellStyle money(String cur) {
            return money.computeIfAbsent(cur, c -> {
                CellStyle s = style(plain, HorizontalAlignment.GENERAL, true);
                s.setDataFormat(wb.createDataFormat().getFormat(accounting(c)));
                return s;
            });
        }

        CellStyle moneyTotal(String cur) {
            return moneyTotal.computeIfAbsent(cur, c -> {
                CellStyle s = style(bold, HorizontalAlignment.GENERAL, true);
                s.setBorderTop(BorderStyle.MEDIUM); s.setBorderBottom(BorderStyle.MEDIUM);
                s.setBorderLeft(BorderStyle.MEDIUM); s.setBorderRight(BorderStyle.MEDIUM);
                s.setDataFormat(wb.createDataFormat().getFormat(accounting(c)));
                return s;
            });
        }

        static String accounting(String cur) {
            String c = cur == null || cur.isBlank() ? "" : "\"" + cur.replace("\"", "") + "\"";
            return "_(" + c + "* #,##0.00_);_(" + c + "* (#,##0.00);_(" + c + "* \"-\"??_);_(@_)";
        }

        CellStyle style(Font f, HorizontalAlignment align, boolean borders) {
            CellStyle s = wb.createCellStyle();
            s.setFont(f);
            s.setAlignment(align);
            s.setVerticalAlignment(VerticalAlignment.CENTER);
            if (borders) {
                s.setBorderTop(BorderStyle.THIN); s.setBorderBottom(BorderStyle.THIN);
                s.setBorderLeft(BorderStyle.THIN); s.setBorderRight(BorderStyle.THIN);
            }
            return s;
        }
    }
}
