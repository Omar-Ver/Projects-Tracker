package com.poms.web;

import com.poms.service.ExcelExportService;
import com.poms.web.dto.ExportDtos.ExcelExportRequest;
import com.poms.web.dto.ExportDtos.ExportColumns;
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

    @GetMapping("/excel/columns")
    @Operation(summary = "Fields that can go in an export of this source (only those your role may see), and the default ones")
    public ExportColumns columns(@RequestParam(defaultValue = "EMPLOYEES") String source) { return exports.columns(source); }

    @PostMapping("/table")
    @Operation(summary = "Excel file of a table put together on screen (the Talent Pool's candidate table)")
    public ResponseEntity<byte[]> table(@Valid @RequestBody com.poms.web.dto.ExportDtos.TableRequest req) { return send(exports.table(req)); }

    @PostMapping("/excel")
    @Operation(summary = "Excel file of employees, vacant positions or upcoming renewals: selected rows or all, one sheet or one per project")
    public ResponseEntity<byte[]> excel(@Valid @RequestBody ExcelExportRequest req) {
        return send(exports.export(req));
    }

    private static ResponseEntity<byte[]> send(ExcelExportService.File f) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + f.name() + "\"")
                .header(HttpHeaders.CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                .body(f.bytes());
    }
}
