package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.Employee;
import com.poms.repository.EmployeeRepository;
import com.poms.web.dto.RenewalDtos.RenewalRow;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFCellStyle;
import org.apache.poi.xssf.usermodel.XSSFColor;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;

/**
 * Renewal list as an Excel sheet, in the HR renewal format:
 * Project | HR Code | Full Name | Short Name | Business Unit | Department | Team | Direct Manager | Title | Hiring Date | Contract End Date.
 * Business unit, department and direct manager aren't stored per person; they are given once for the whole list.
 * Rows are in hiring-date order; the contract end date is the current contract end (the renewal date).
 */
@Service
public class RenewalExcelService {

    private static final String[] HEADERS = {"Project", "HR Code", "Full Name", "Short Name", "Business Unit", "Department",
            "Team", "Direct Manager", "Title", "Hiring Date", "Contract End Date"};
    private static final int[] WIDTHS = {12, 10, 44, 30, 20, 20, 18, 17, 32, 12, 17};   // characters
    private static final byte[] NAVY = {(byte) 0x0B, (byte) 0x23, (byte) 0x3F};

    private final RenewalService renewals;
    private final EmployeeRepository employees;

    public RenewalExcelService(RenewalService renewals, EmployeeRepository employees) {
        this.renewals = renewals; this.employees = employees;
    }

    @Transactional(readOnly = true)
    public byte[] xlsx(List<Long> ids, String businessUnit, String department, String directManager) {
        if (ids == null || ids.isEmpty()) throw ApiException.rule("Select at least one person for the list.");
        Map<Long, RenewalRow> rows = renewals.rowsFor(ids);
        if (rows.isEmpty()) throw ApiException.rule("None of the selected people were found.");
        Map<Long, Employee> people = new HashMap<>();
        for (Employee e : employees.findAllById(rows.keySet())) people.put(e.getId(), e);
        List<RenewalRow> ordered = new ArrayList<>(rows.values());
        ordered.sort(Comparator.comparing((RenewalRow r) -> people.get(r.id()).getHireDate(), Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(r -> nz(r.hrCode())));

        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sh = wb.createSheet("Renewal list");
            Styles st = new Styles(wb);

            Row head = sh.createRow(0);
            head.setHeightInPoints(20);
            for (int c = 0; c < HEADERS.length; c++) {
                Cell cell = head.createCell(c);
                cell.setCellValue(HEADERS[c]);
                cell.setCellStyle(st.header);
                sh.setColumnWidth(c, WIDTHS[c] * 256);
            }

            String bu = blank(businessUnit), dept = blank(department), mgr = blank(directManager);
            int r = 1;
            for (RenewalRow row : ordered) {
                Employee e = people.get(row.id());
                Row x = sh.createRow(r++);
                x.setHeightInPoints(18);
                text(x, 0, row.projectName(), st.boldCenter);
                text(x, 1, row.hrCode(), st.boldCenter);
                text(x, 2, row.fullName(), st.center);
                text(x, 3, e.getShortName() != null ? e.getShortName() : row.fullName(), st.boldCenter);
                text(x, 4, bu, st.boldCenter);
                text(x, 5, dept, st.boldCenter);
                text(x, 6, row.team(), st.boldCenter);
                text(x, 7, mgr, st.boldCenter);
                text(x, 8, row.role(), st.center);
                date(x, 9, e.getHireDate(), st.date);
                date(x, 10, row.contractEndDate() != null ? row.contractEndDate() : row.dueDate(), st.date);
            }
            sh.createFreezePane(0, 1);
            sh.setAutoFilter(new CellRangeAddress(0, Math.max(1, r - 1), 0, HEADERS.length - 1));
            sh.getPrintSetup().setLandscape(true);
            sh.setFitToPage(true);
            sh.getPrintSetup().setFitWidth((short) 1);
            sh.getPrintSetup().setFitHeight((short) 0);
            sh.setRepeatingRows(new CellRangeAddress(0, 0, 0, HEADERS.length - 1));

            wb.write(out);
            return out.toByteArray();
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
    }

    private static void text(Row row, int col, String v, CellStyle style) {
        Cell c = row.createCell(col);
        c.setCellValue(nz(v));
        c.setCellStyle(style);
    }

    private static void date(Row row, int col, LocalDate d, CellStyle style) {
        Cell c = row.createCell(col);
        if (d != null) c.setCellValue(d); else c.setCellValue("");
        c.setCellStyle(style);
    }

    private static String nz(String s) { return s == null ? "" : s; }
    private static String blank(String s) { return s == null || s.isBlank() ? "" : s.trim(); }

    /** Navy header with white bold text; thin borders everywhere; dates as 3-Feb-25. */
    private static final class Styles {
        final CellStyle header, center, boldCenter, date;

        Styles(XSSFWorkbook wb) {
            Font white = wb.createFont(); white.setBold(true); white.setColor(IndexedColors.WHITE.getIndex()); white.setFontHeightInPoints((short) 10);
            Font bold = wb.createFont(); bold.setBold(true); bold.setFontHeightInPoints((short) 10);
            Font plain = wb.createFont(); plain.setFontHeightInPoints((short) 11);
            Function<Font, XSSFCellStyle> base = (font) -> {
                XSSFCellStyle s = wb.createCellStyle();
                s.setFont(font);
                s.setAlignment(HorizontalAlignment.CENTER);
                s.setVerticalAlignment(VerticalAlignment.CENTER);
                for (BorderStyle b : new BorderStyle[]{BorderStyle.THIN}) {
                    s.setBorderTop(b); s.setBorderBottom(b); s.setBorderLeft(b); s.setBorderRight(b);
                }
                return s;
            };
            XSSFCellStyle h = base.apply(white);
            h.setFillForegroundColor(new XSSFColor(NAVY, null));
            h.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            h.setWrapText(true);
            header = h;
            center = base.apply(plain);
            boldCenter = base.apply(bold);
            XSSFCellStyle d = base.apply(plain);
            d.setDataFormat(wb.getCreationHelper().createDataFormat().getFormat("d-mmm-yy"));
            date = d;
        }
    }
}
