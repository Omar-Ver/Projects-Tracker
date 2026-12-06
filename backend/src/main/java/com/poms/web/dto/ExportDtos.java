package com.poms.web.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

import java.util.List;

public final class ExportDtos {
    private ExportDtos() {}

    /**
     * What goes in the Excel file.
     * source: EMPLOYEES | VACANCIES | RENEWALS.
     * ids: only these rows (employee ids; vacancy ids for VACANCIES); empty = everything matching the filters.
     * projects: only these projects (by name; "" = no project); empty = all.
     * status: employees HIRED | RESIGNING | RESIGNED, vacancies OPEN | FILLED | CANCELLED; blank = all.
     * renewalType CONTRACT | PO, from month (yyyy-MM, default this month) for {@code months} months, plus overdue ones.
     * perProject: one sheet per project (and a summary) instead of one sheet.
     */
    public record ExcelExportRequest(
            @NotBlank(message = "Choose what to export") @Pattern(regexp = "EMPLOYEES|VACANCIES|RENEWALS") String source,
            List<Long> ids, List<String> projects, String status,
            String renewalType, String month, Integer months, Boolean includeOverdue,
            Boolean perProject) {}
}
