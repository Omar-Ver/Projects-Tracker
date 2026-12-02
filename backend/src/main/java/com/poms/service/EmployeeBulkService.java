package com.poms.service;

import com.poms.common.ApiException;
import com.poms.security.Access;
import com.poms.web.dto.EmployeeDtos.*;
import com.poms.web.dto.RenewalDtos.BulkResult;
import com.poms.web.dto.RenewalDtos.BulkRowResult;
import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;

/**
 * Actions on several employees at once. Each person is handled in their own transaction, so one refusal
 * (e.g. a resigned profile) doesn't undo the others; the result lists what happened to each.
 */
@Service
public class EmployeeBulkService {

    private final EmployeeService employees;

    public EmployeeBulkService(EmployeeService employees) { this.employees = employees; }

    public BulkResult edit(BulkEditRequest req) {
        if (req.team() == null && req.recruiter() == null && req.noticePeriod() == null && req.contractEndDate() == null)
            throw ApiException.rule("Choose at least one field to change.");
        return each(req.employeeIds(), id -> employees.bulkEdit(id, req));
    }

    public BulkResult lastWorkingDay(BulkLastWorkingDayRequest req) {
        return each(req.employeeIds(), id -> {
            LifecycleChange c = employees.setLastWorkingDay(id, new LastWorkingDayRequest(req.lastWorkingDay(), req.requireReplacement(), false));
            employees.setResignationReason(id, req.reason());
            return String.join(" ", c.messages());
        });
    }

    /** Excel sheet of the chosen people with the columns this user's role may see. */
    public byte[] export(List<Long> ids) {
        Set<Long> wanted = new LinkedHashSet<>(ids);
        List<EmployeeSummary> rows = employees.list(null, null).stream().filter(s -> wanted.contains(s.id())).toList();
        boolean sal = Access.seesSalary(), bud = Access.seesBudget(), con = Access.seesContacts();
        List<String> head = new ArrayList<>(List.of("HR code", "Full name", "Role", "Team", "Status", "Project", "PO", "Line", "Unit price", "Currency"));
        if (bud) head.add("Position budget");
        if (sal) head.add("Current salary");
        head.addAll(List.of("Hire date", "Last working day", "Contract end"));
        if (con) head.addAll(List.of("Email", "Phone"));
        try (Workbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sh = wb.createSheet("Employees");
            CellStyle bold = wb.createCellStyle();
            Font f = wb.createFont(); f.setBold(true); bold.setFont(f);
            CellStyle date = wb.createCellStyle();
            date.setDataFormat(wb.getCreationHelper().createDataFormat().getFormat("yyyy-mm-dd"));
            CellStyle num = wb.createCellStyle();
            num.setDataFormat(wb.getCreationHelper().createDataFormat().getFormat("#,##0.00"));
            Row h = sh.createRow(0);
            for (int i = 0; i < head.size(); i++) { Cell c = h.createCell(i); c.setCellValue(head.get(i)); c.setCellStyle(bold); }
            int r = 1;
            for (EmployeeSummary s : rows) {
                List<Object> v = new ArrayList<>(Arrays.asList(s.employeeId(), s.fullName(), s.role(), s.team(), s.status(), s.projectName(),
                        s.currentPoNumber(), s.currentLineNumber(), s.billingRate(), s.currency()));
                if (bud) v.add(s.positionBudget());
                if (sal) v.add(s.monthlySalary());
                v.addAll(Arrays.asList(s.hireDate(), s.lastWorkingDay(), s.contractEndDate()));
                if (con) { v.add(s.email()); v.add(s.phone()); }
                Row row = sh.createRow(r++);
                for (int i = 0; i < v.size(); i++) {
                    Object o = v.get(i);
                    if (o == null) continue;
                    Cell c = row.createCell(i);
                    if (o instanceof BigDecimal b) { c.setCellValue(b.doubleValue()); c.setCellStyle(num); }
                    else if (o instanceof LocalDate d) { c.setCellValue(d); c.setCellStyle(date); }
                    else c.setCellValue(o.toString());
                }
            }
            for (int i = 0; i < head.size(); i++) sh.autoSizeColumn(i);
            sh.createFreezePane(0, 1);
            wb.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new IllegalStateException("Could not build the Excel file", e);
        }
    }

    private BulkResult each(List<Long> ids, Function<Long, String> action) {
        Map<Long, EmployeeSummary> who = new HashMap<>();
        for (EmployeeSummary s : employees.list(null, null)) who.put(s.id(), s);
        List<BulkRowResult> out = new ArrayList<>();
        for (Long id : new LinkedHashSet<>(ids)) {
            EmployeeSummary s = who.get(id);
            if (s == null) { out.add(new BulkRowResult(id, null, null, false, "Employee not found.")); continue; }
            try {
                out.add(new BulkRowResult(id, s.employeeId(), s.fullName(), true, action.apply(id)));
            } catch (ApiException ex) {
                String msg = ex.getFieldErrors() != null && !ex.getFieldErrors().isEmpty()
                        ? String.join(" ", ex.getFieldErrors().values()) : ex.getMessage();
                out.add(new BulkRowResult(id, s.employeeId(), s.fullName(), false, msg));
            }
        }
        int ok = (int) out.stream().filter(BulkRowResult::ok).count();
        return new BulkResult(ok, out.size() - ok, out);
    }
}
