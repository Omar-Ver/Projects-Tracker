package com.poms.web;

import com.poms.service.ExportService;
import com.poms.service.InvoicePdfService;
import com.poms.service.InvoiceService;
import com.poms.service.InvoiceSheetService;
import com.poms.web.dto.InvoiceDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Locale;

@RestController
@RequestMapping("/api/invoices")
@Tag(name = "Invoices", description = "Monthly pro-rata invoicing")
public class InvoiceController {

    private static final MediaType XLSX = MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    private final InvoiceService service;
    private final ExportService export;
    private final InvoicePdfService pdf;
    private final InvoiceSheetService sheet;

    public InvoiceController(InvoiceService service, ExportService export, InvoicePdfService pdf, InvoiceSheetService sheet) {
        this.service = service; this.export = export; this.pdf = pdf; this.sheet = sheet;
    }

    @GetMapping("/billing-state")
    @Operation(summary = "For a billing month: each PO with billable time and whether it is invoiced, partly invoiced or not")
    public MonthBillingState billingState(@RequestParam int year, @RequestParam int month) { return service.billingState(year, month); }

    @GetMapping("/preview")
    @Operation(summary = "Generate (without saving) the invoice for a month, optionally filtered by project / PO")
    public InvoicePreview preview(@Valid @ModelAttribute InvoiceRequest req) { return service.preview(req); }

    @GetMapping("/preview/export")
    @Operation(summary = "Export a generated invoice as csv, xlsx or pdf")
    public ResponseEntity<byte[]> exportPreview(@Valid @ModelAttribute InvoiceRequest req,
                                                @RequestParam(defaultValue = "csv") String format) {
        InvoicePreview p = service.preview(req);
        String name = String.format("invoice-%04d-%02d%s", req.year(), req.month(),
                p.poNumber() == null ? "" : "-" + p.poNumber());
        return file(p, "Invoice (draft) " + String.format("%04d-%02d", req.year(), req.month()), name, format, null, null);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Issue (save) the invoice - stores an immutable snapshot with an invoice number")
    public IssuedInvoice issue(@Valid @RequestBody InvoiceRequest req) { return service.issue(req); }

    @GetMapping
    public List<InvoiceSummary> list() { return service.list(); }

    @GetMapping("/{id}")
    public IssuedInvoice get(@PathVariable Long id) { return service.get(id); }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Delete (void) an issued invoice")
    public void delete(@PathVariable Long id) { service.delete(id); }

    @GetMapping("/{id}/export")
    public ResponseEntity<byte[]> exportIssued(@PathVariable Long id, @RequestParam(defaultValue = "csv") String format) {
        IssuedInvoice inv = service.get(id);
        return file(inv.content(), "Invoice " + inv.summary().invoiceNumber(), inv.summary().invoiceNumber(), format,
                inv.summary().invoiceNumber(), inv.summary().issuedAt());
    }

    private ResponseEntity<byte[]> file(InvoicePreview p, String title, String baseName, String format, String number, java.time.Instant issuedAt) {
        if ("pdf".equalsIgnoreCase(format)) {
            return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF)
                    .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(baseName + ".pdf").build().toString())
                    .body(pdf.render(p, number, issuedAt));
        }
        if ("sheet".equalsIgnoreCase(format)) { // client billing sheet: one tab per PO
            return ResponseEntity.ok().contentType(XLSX)
                    .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(baseName + "-sheet.xlsx").build().toString())
                    .body(sheet.xlsx(p));
        }
        boolean xlsx = "xlsx".equals(format.toLowerCase(Locale.ROOT)) || "excel".equals(format.toLowerCase(Locale.ROOT));
        byte[] body = xlsx ? export.xlsx(p, title) : export.csv(p, title);
        return ResponseEntity.ok()
                .contentType(xlsx ? XLSX : new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename(baseName + (xlsx ? ".xlsx" : ".csv")).build().toString())
                .body(body);
    }
}
