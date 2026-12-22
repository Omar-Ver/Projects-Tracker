package com.poms.web.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

import java.util.List;

public final class ExportDtos {
    private ExportDtos() {}

    /** The fields one may put in an export (only those their role can see), and the ones ticked by default. */
    public record ExportColumns(List<String> all, List<String> defaults) {}

    /** A table made on screen (columns, order and words as the user left them), written as it is: a titled table for each group. */
    public record TableRequest(@NotBlank @jakarta.validation.constraints.Size(max = 100) String name,
                               @jakarta.validation.constraints.NotEmpty @jakarta.validation.constraints.Size(max = 40) List<@jakarta.validation.constraints.NotNull @jakarta.validation.constraints.Size(max = 100) String> columns,
                               @jakarta.validation.constraints.NotEmpty @jakarta.validation.constraints.Size(max = 500) List<@jakarta.validation.constraints.NotNull @jakarta.validation.Valid TableGroup> groups) {}
    public record TableGroup(@jakarta.validation.constraints.Size(max = 200) String title,
                             @jakarta.validation.constraints.NotNull @jakarta.validation.constraints.Size(max = 5000) List<@jakarta.validation.constraints.NotNull List<Object>> rows) {}

    /**
     * What goes in the Excel file.
     * source: EMPLOYEES | VACANCIES | RENEWALS.
     * ids: only these rows (employee ids; vacancy ids for VACANCIES); empty = everything matching the filters.
     * projects: only these projects (by name; "" = no project); empty = all.
     * status: employees HIRED | RESIGNING | RESIGNED, vacancies OPEN | FILLED | CANCELLED; blank = all.
     * statuses: several of those at once (rows matching any of them); used instead of status when given.
     * renewalType CONTRACT | PO, from month (yyyy-MM, default this month) for {@code months} months, plus overdue ones.
     * perProject: one sheet per project (and a summary) instead of one sheet.
     * columns: the fields to put in the file, in this order (names from /api/exports/excel/columns); empty = all.
     * layout: TABLE (titled table per project) or LIST (plain list with filters).
     */
    public record ExcelExportRequest(
            @NotBlank(message = "Choose what to export") @Pattern(regexp = "EMPLOYEES|VACANCIES|RENEWALS") String source,
            List<Long> ids, List<String> projects, String status,
            String renewalType, String month, Integer months, Boolean includeOverdue,
            Boolean perProject, List<String> statuses, List<String> columns, String layout) {

        /** TABLE (default): a titled table per project, like a report. LIST: one plain header row with filters. */
        public boolean table() { return !"LIST".equalsIgnoreCase(layout); }

        /** The statuses asked for, upper case; empty = every status. */
        public java.util.Set<String> statusSet() {
            java.util.Set<String> out = new java.util.HashSet<>();
            if (statuses != null) statuses.stream().filter(s -> s != null && !s.isBlank()).forEach(s -> out.add(s.trim().toUpperCase()));
            else if (status != null && !status.isBlank()) out.add(status.trim().toUpperCase());
            return out;
        }
    }
}
