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
}
