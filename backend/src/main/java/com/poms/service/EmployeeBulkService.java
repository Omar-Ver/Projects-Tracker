package com.poms.service;

import com.poms.common.ApiException;
import com.poms.security.Access;
import com.poms.web.dto.EmployeeDtos.*;
import com.poms.web.dto.RenewalDtos.BulkResult;
import com.poms.web.dto.RenewalDtos.BulkRowResult;
import org.springframework.stereotype.Service;

import java.util.*;
import java.util.function.Function;

/**
 * Actions on several employees at once. Each person is handled in their own transaction, so one refusal
 * (e.g. a resigned profile) doesn't undo the others; the result lists what happened to each.
 */
@Service
public class EmployeeBulkService {

    private final EmployeeService employees;
    private final ExcelExportService exports;

    public EmployeeBulkService(EmployeeService employees, ExcelExportService exports) { this.employees = employees; this.exports = exports; }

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
    public byte[] export(List<Long> ids) { return exports.employees(ids); }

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
