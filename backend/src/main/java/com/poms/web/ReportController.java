package com.poms.web;

import com.poms.service.ReportPdfService;
import com.poms.service.ReportService;
import com.poms.service.ReportService.Options;
import com.poms.service.ReportService.ReportRequest;
import com.poms.service.ReportService.ReportResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;

/** Reports: build, export. Needs the "Reports" section (SecurityConfig); figures follow the user's field access. */
@RestController
@RequestMapping("/api/reports")
@Tag(name = "Reports")
public class ReportController {

    private final ReportService reports;
    private final ReportPdfService pdf;

    public ReportController(ReportService reports, ReportPdfService pdf) { this.reports = reports; this.pdf = pdf; }

    @GetMapping("/options")
    @Operation(summary = "Report types, groupings, filters and columns available to you")
    public Options options() { return reports.options(); }

    @PostMapping("/run")
    @Operation(summary = "Build a report from a definition")
    public ReportResult run(@RequestBody ReportRequest req) { return reports.run(req); }

    @PostMapping("/export")
    @Operation(summary = "The same report as an Excel file (format=xlsx, the default) or a PDF (format=pdf)")
    public ResponseEntity<byte[]> export(@RequestBody ReportRequest req, @RequestParam(defaultValue = "xlsx") String format) {
        ReportResult r = reports.run(req);
        String name = r.title().toLowerCase().replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
        boolean isPdf = "pdf".equalsIgnoreCase(format);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + name + "-" + LocalDate.now() + (isPdf ? ".pdf" : ".xlsx") + "\"")
                .header(HttpHeaders.CONTENT_TYPE, isPdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                .body(isPdf ? pdf.render(r, new ReportPdfService.PdfOptions(req.pdfSections(), req.chart())) : reports.excel(r));
    }
}
