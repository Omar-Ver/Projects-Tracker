package com.poms.service;

import com.poms.web.dto.InvoiceDtos.InvoiceLineDto;
import com.poms.web.dto.InvoiceDtos.InvoicePreview;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Month;
import java.time.format.TextStyle;
import java.util.Locale;

/** CSV and Excel exports of an invoice (PDF is produced by the browser's print view). */
@Service
public class ExportService {

    private static final String[] HEADERS = {"PO Number", "Line Item", "Line Description", "Employee ID", "Employee Name",
            "Billing From", "Billing To", "Active Days", "Total Days", "Monthly Rate", "Billed Amount", "Notes"};

    public byte[] csv(InvoicePreview p, String title) {
        StringBuilder sb = new StringBuilder("﻿"); // BOM so Excel opens UTF-8 correctly
        sb.append(csv(title)).append('\n');
        sb.append("Billing Period,").append(p.periodStart()).append(" to ").append(p.periodEnd()).append('\n');
        if (p.projectName() != null) sb.append("Project,").append(csv(p.projectName())).append('\n');
        if (p.poNumber() != null) sb.append("PO Number,").append(csv(p.poNumber())).append('\n');
        sb.append('\n').append(String.join(",", HEADERS)).append('\n');
        for (InvoiceLineDto l : p.lines()) {
            sb.append(String.join(",", csv(l.poNumber()), csv(l.lineNumber()), csv(l.lineDescription()), csv(l.employeeId()),
                    csv(l.employeeName()), l.periodFrom().toString(), l.periodTo().toString(), String.valueOf(l.activeDays()),
                    String.valueOf(l.totalDays()), l.monthlyRate().toPlainString(), l.amount().toPlainString(),
                    csv(l.note()))).append('\n');
        }
        sb.append(",,,,,,,,,Total (").append(p.currency()).append("),").append(p.total().toPlainString()).append(",\n");
        return sb.toString().getBytes(StandardCharsets.UTF_8);
    }

    public byte[] xlsx(InvoicePreview p, String title) {
        try (Workbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sh = wb.createSheet("Invoice " + p.year() + "-" + String.format("%02d", p.month()));
            CellStyle bold = wb.createCellStyle();
            Font bf = wb.createFont(); bf.setBold(true); bold.setFont(bf);
            CellStyle titleStyle = wb.createCellStyle();
            Font tf = wb.createFont(); tf.setBold(true); tf.setFontHeightInPoints((short) 14); titleStyle.setFont(tf);
            CellStyle money = wb.createCellStyle();
            money.setDataFormat(wb.createDataFormat().getFormat("#,##0.00"));
            CellStyle date = wb.createCellStyle();
            date.setDataFormat(wb.createDataFormat().getFormat("yyyy-mm-dd"));
            CellStyle header = wb.createCellStyle();
            header.cloneStyleFrom(bold);
            header.setFillForegroundColor(IndexedColors.GREY_25_PERCENT.getIndex());
            header.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            header.setBorderBottom(BorderStyle.THIN);

            int r = 0;
            Row t = sh.createRow(r++); cell(t, 0, title, titleStyle);
            sh.addMergedRegion(new CellRangeAddress(0, 0, 0, 6));
            Row per = sh.createRow(r++);
            cell(per, 0, "Billing period", bold);
            cell(per, 1, Month.of(p.month()).getDisplayName(TextStyle.FULL, Locale.ENGLISH) + " " + p.year()
                    + " (" + p.periodStart() + " to " + p.periodEnd() + ", " + p.totalDays() + " days)", null);
            if (p.projectName() != null) { Row pr = sh.createRow(r++); cell(pr, 0, "Project", bold); cell(pr, 1, p.projectName(), null); }
            if (p.poNumber() != null) { Row po = sh.createRow(r++); cell(po, 0, "PO Number", bold); cell(po, 1, p.poNumber(), null); }
            r++;

            Row h = sh.createRow(r++);
            for (int i = 0; i < HEADERS.length; i++) cell(h, i, HEADERS[i], header);
            for (InvoiceLineDto l : p.lines()) {
                Row row = sh.createRow(r++);
                cell(row, 0, l.poNumber(), null);
                cell(row, 1, l.lineNumber(), null);
                cell(row, 2, l.lineDescription(), null);
                cell(row, 3, l.employeeId(), null);
                cell(row, 4, l.employeeName(), null);
                Cell f = row.createCell(5); f.setCellValue(l.periodFrom()); f.setCellStyle(date);
                Cell to = row.createCell(6); to.setCellValue(l.periodTo()); to.setCellStyle(date);
                row.createCell(7).setCellValue(l.activeDays());
                row.createCell(8).setCellValue(l.totalDays());
                Cell rate = row.createCell(9); rate.setCellValue(l.monthlyRate().doubleValue()); rate.setCellStyle(money);
                Cell amt = row.createCell(10); amt.setCellValue(l.amount().doubleValue()); amt.setCellStyle(money);
                cell(row, 11, l.note(), null);
            }
            Row tot = sh.createRow(r);
            cell(tot, 9, "Total (" + p.currency() + ")", bold);
            Cell tc = tot.createCell(10); tc.setCellValue(p.total().doubleValue());
            CellStyle boldMoney = wb.createCellStyle(); boldMoney.cloneStyleFrom(money); boldMoney.setFont(bf);
            tc.setCellStyle(boldMoney);
            for (int i = 0; i < HEADERS.length; i++) sh.autoSizeColumn(i);
            wb.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static void cell(Row row, int col, String value, CellStyle style) {
        Cell c = row.createCell(col);
        c.setCellValue(value == null ? "" : value);
        if (style != null) c.setCellStyle(style);
    }

    private static String csv(String v) {
        if (v == null) return "";
        boolean quote = v.contains(",") || v.contains("\"") || v.contains("\n");
        String s = v.replace("\"", "\"\"");
        // neutralise spreadsheet formula injection
        if (!s.isEmpty() && "=+-@".indexOf(s.charAt(0)) >= 0) s = "'" + s;
        return quote ? "\"" + s + "\"" : s;
    }
}
