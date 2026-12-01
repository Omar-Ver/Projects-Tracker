package com.poms.web;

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

    public ReportController(ReportService reports) { this.reports = reports; }

    @GetMapping("/options")
    @Operation(summary = "Report types, groupings, filters and columns available to you")
    public Options options() { return reports.options(); }

    @PostMapping("/run")
    @Operation(summary = "Build a report from a definition")
    public ReportResult run(@RequestBody ReportRequest req) { return reports.run(req); }

    @PostMapping("/export")
    @Operation(summary = "The same report as an Excel file")
    public ResponseEntity<byte[]> export(@RequestBody ReportRequest req) {
        ReportResult r = reports.run(req);
        String name = r.title().toLowerCase().replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + name + "-" + LocalDate.now() + ".xlsx\"")
                .header(HttpHeaders.CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                .body(reports.excel(r));
    }
}
