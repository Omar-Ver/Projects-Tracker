package com.poms.web;

import com.poms.service.ExcelExportService;
import com.poms.web.dto.ExportDtos.ExcelExportRequest;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** Excel exports from the Employees / Candidates page (needs "Excel exports"). */
@RestController
@RequestMapping("/api/exports")
public class ExportController {

    private final ExcelExportService exports;

    public ExportController(ExcelExportService exports) { this.exports = exports; }

    @PostMapping("/excel")
    @Operation(summary = "Excel file of employees, vacant positions or upcoming renewals: selected rows or all, one sheet or one per project")
    public ResponseEntity<byte[]> excel(@Valid @RequestBody ExcelExportRequest req) {
        ExcelExportService.File f = exports.export(req);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + f.name() + "\"")
                .header(HttpHeaders.CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                .body(f.bytes());
    }
}
