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

    @GetMapping("/waiting/export")
    @Operation(summary = "Billing sheet (xlsx) of the people working in the month without a PO, at their temporary unit price")
    public ResponseEntity<byte[]> exportWaiting(@Valid @ModelAttribute InvoiceRequest req) {
        String name = String.format("waiting-for-po-%04d-%02d-sheet.xlsx", req.year(), req.month());
        return ResponseEntity.ok().contentType(XLSX)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(name).build().toString())
                .body(sheet.waitingXlsx(service.preview(req)));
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


    /** Deletes several issued invoices, each with the same rules and log entry as deleting one. Says what happened to each. */
    @DeleteMapping
    @Operation(summary = "Delete several issued invoices (ids=1,2,3)")
    public List<java.util.Map<String, Object>> deleteMany(@RequestParam List<Long> ids) {
        List<java.util.Map<String, Object>> out = new java.util.ArrayList<>();
        for (Long id : new java.util.LinkedHashSet<>(ids)) {
            try { service.delete(id); out.add(java.util.Map.of("id", id, "deleted", true)); }
            catch (com.poms.common.ApiException e) { out.add(java.util.Map.of("id", id, "deleted", false, "message", String.valueOf(e.getMessage()))); }
        }
        return out;
    }

    /** Several issued invoices in one zip, each file made exactly like its own download (billing sheet, Excel, PDF or CSV). */
    @GetMapping("/bulk-export")
    @Operation(summary = "Download several issued invoices as one zip (format = sheet, xlsx, pdf or csv)")
    public ResponseEntity<byte[]> exportMany(@RequestParam List<Long> ids, @RequestParam(defaultValue = "pdf") String format) throws java.io.IOException {
        if (ids.isEmpty()) throw com.poms.common.ApiException.rule("Pick at least one invoice.");
        var bytes = new java.io.ByteArrayOutputStream();
        java.util.Set<String> used = new java.util.HashSet<>();
        try (var zip = new java.util.zip.ZipOutputStream(bytes, java.nio.charset.StandardCharsets.UTF_8)) {
            for (Long id : new java.util.LinkedHashSet<>(ids)) {
                IssuedInvoice inv = service.get(id);
                var s = inv.summary();
                Rendered r = render(inv.content(), "Invoice " + s.invoiceNumber(), s.invoiceNumber(), format, s.invoiceNumber(), s.issuedAt());
                String base = safeName(String.join(" - ", java.util.stream.Stream.of(s.invoiceNumber(), s.projectName(),
                        java.time.Month.of(s.month()).getDisplayName(java.time.format.TextStyle.FULL, Locale.ENGLISH) + " " + s.year(), s.poNumber())
                        .filter(x -> x != null && !x.isBlank()).toList()));
                String ext = r.fileName().substring(r.fileName().lastIndexOf('.'));
                String name = base + ext;
                for (int n = 2; !used.add(name.toLowerCase(Locale.ROOT)); n++) name = base + " (" + n + ")" + ext;
                zip.putNextEntry(new java.util.zip.ZipEntry(name));
                zip.write(r.body());
                zip.closeEntry();
            }
        }
        String label = switch (format.toLowerCase(Locale.ROOT)) { case "sheet" -> "billing-sheets"; case "xlsx", "excel" -> "excel"; case "csv" -> "csv"; default -> "pdf"; };
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/zip"))
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename("invoices-" + label + ".zip").build().toString())
                .body(bytes.toByteArray());
    }

    /** Characters Windows doesn't allow in file names are dropped. */
    private static String safeName(String s) {
        String out = s.replaceAll("[\\\\/:*?\"<>|]+", " ").replaceAll("\\s+", " ").trim();
        return out.length() > 150 ? out.substring(0, 150).trim() : out;
    }

    private record Rendered(byte[] body, String fileName, MediaType type) {}

    private ResponseEntity<byte[]> file(InvoicePreview p, String title, String baseName, String format, String number, java.time.Instant issuedAt) {
        Rendered r = render(p, title, baseName, format, number, issuedAt);
        return ResponseEntity.ok().contentType(r.type())
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(r.fileName()).build().toString())
                .body(r.body());
    }

    private Rendered render(InvoicePreview p, String title, String baseName, String format, String number, java.time.Instant issuedAt) {
        if ("pdf".equalsIgnoreCase(format)) return new Rendered(pdf.render(p, number, issuedAt), baseName + ".pdf", MediaType.APPLICATION_PDF);
        if ("sheet".equalsIgnoreCase(format)) return new Rendered(sheet.xlsx(p), baseName + "-sheet.xlsx", XLSX); // one tab per PO
        boolean xlsx = "xlsx".equals(format.toLowerCase(Locale.ROOT)) || "excel".equals(format.toLowerCase(Locale.ROOT));
        return new Rendered(xlsx ? export.xlsx(p, title) : export.csv(p, title), baseName + (xlsx ? ".xlsx" : ".csv"),
                xlsx ? XLSX : new MediaType("text", "csv", java.nio.charset.StandardCharsets.UTF_8));
    }
}
