package com.poms.web.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** Excel (HR tracking sheet) import: preview report and result. */
public final class ImportDtos {
    private ImportDtos() {}

    public record ImportWarning(int row, String message) {}

    public record ImportPo(String poNumber, String projectName, LocalDate startDate, LocalDate endDate,
                           int lineItems, int headcount, long employees, long openVacancies, BigDecimal monthlyValue) {}

    public record ImportReport(boolean applied, String sheetName, String clientName, String currency,
                               int rowsRead, int rowsSkipped,
                               Map<String, Integer> counts,
                               /* what is in the database now and would be replaced */
                               Map<String, Long> existing,
                               List<ImportPo> purchaseOrders,
                               List<String> columnsFound,
                               List<String> columnsIgnored,
                               List<ImportWarning> warnings) {}

    // ---- Update people from a sheet: the admin maps the sheet's columns to fields and picks how rows find people

    /** A field a sheet column can be mapped to; matchable ones can also be used to find the person. */
    public record FieldOption(String key, String label, String type, boolean matchable) {}

    public record SheetColumn(int index, String header, List<String> samples, String suggested) {}

    public record SheetColumns(String sheetName, List<String> sheets, int headerRow, int dataRows,
                               List<SheetColumn> columns, List<FieldOption> fields) {}

    public record FieldChange(int row, Long employeeId, String employeeCode, String name, String field, String from, String to) {}

    public record PeopleUpdateReport(boolean applied, String sheetName, String matchBy, int rowsRead, int matched,
                                     int peopleChanged, int fieldsChanged, int keptExisting,
                                     List<FieldChange> changes, List<ImportWarning> notFound, List<ImportWarning> warnings) {}
}
