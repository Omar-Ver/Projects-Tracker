package com.poms.web;

import com.poms.service.RenewalService;
import com.poms.web.dto.RenewalDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Under /api/employees so the existing rules apply: everyone can view, the Employees permission can act. */
@RestController
@RequestMapping("/api/employees/renewals")
@Tag(name = "Contract renewals", description = "Upcoming contract renewals, bulk renew / not renewed, SPOC renewal list PDF")
public class RenewalController {

    private final RenewalService service;
    private final com.poms.service.RenewalExcelService excel;

    public RenewalController(RenewalService service, com.poms.service.RenewalExcelService excel) { this.service = service; this.excel = excel; }

    @GetMapping
    @Operation(summary = "Contracts (type=CONTRACT) or POs (type=PO) ending in a month (month=yyyy-MM, default this month)")
    public RenewalList list(@RequestParam(required = false) @org.springframework.format.annotation.DateTimeFormat(pattern = "yyyy-MM") java.time.YearMonth month,
                            @RequestParam(defaultValue = "CONTRACT") String type,
                            @RequestParam(defaultValue = "false") boolean overdue) {
        return service.list(month, type, overdue);
    }

    @PostMapping("/fill-contract-dates")
    @Operation(summary = "Set missing contract end dates from hire dates (one year from joining, renewed yearly)")
    public FillResult fillContractDates() { return service.fillContractDates(); }

    @PostMapping("/renew")
    @Operation(summary = "Renew the selected contracts to a date, or by N months after each one's current end")
    public BulkResult renew(@RequestBody RenewRequest req) { return service.renew(req); }

    @PostMapping("/terminate")
    @Operation(summary = "Not renewed: set the last working day, keeping the PO position (vacancy) or closing it")
    public BulkResult terminate(@RequestBody TerminateRequest req) { return service.terminate(req); }

    @GetMapping("/pdf")
    @Operation(summary = "Renewal list PDF for the selected people, one section per SPOC")
    public ResponseEntity<byte[]> pdf(@RequestParam List<Long> ids, @RequestParam(required = false) String spoc) {
        String name = "Renewal list " + java.time.LocalDate.now() + ".pdf";
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name).build().toString())
                .body(service.pdf(ids, spoc));
    }

    @GetMapping("/xlsx")
    @Operation(summary = "Renewal list as an Excel sheet (HR format); business unit, department and direct manager apply to every row")
    public ResponseEntity<byte[]> xlsx(@RequestParam List<Long> ids, @RequestParam(required = false) String businessUnit,
                                       @RequestParam(required = false) String department, @RequestParam(required = false) String directManager) {
        String name = "Renewal list " + java.time.LocalDate.now() + ".xlsx";
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name).build().toString())
                .body(excel.xlsx(ids, businessUnit, department, directManager));
    }
}
