package com.poms.web;

import com.poms.service.EmployeeBulkService;
import com.poms.service.MergeService;
import com.poms.service.MergeService.MergeResult;
import com.poms.web.dto.EmployeeDtos.BulkEditRequest;
import com.poms.web.dto.EmployeeDtos.BulkLastWorkingDayRequest;
import com.poms.web.dto.EmployeeDtos.MergeRequest;
import com.poms.web.dto.RenewalDtos.BulkResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;

/**
 * Bulk actions on selected employees, and merging two records. Bulk changes need "Employees"; merges also need
 * "Delete Records" for that area, because the merged-in record is removed (SecurityConfig).
 */
@RestController
@RequestMapping("/api")
@Tag(name = "Bulk actions & merge")
public class BulkController {

    private final EmployeeBulkService bulk;
    private final MergeService merge;

    public BulkController(EmployeeBulkService bulk, MergeService merge) { this.bulk = bulk; this.merge = merge; }

    @PostMapping("/employees/bulk/edit")
    @Operation(summary = "Change team, recruiter, notice period or contract end for several people")
    public BulkResult edit(@Valid @RequestBody BulkEditRequest req) { return bulk.edit(req); }

    @PostMapping("/employees/bulk/last-working-day")
    @Operation(summary = "Set the same last working day (and replacement decision) for several people")
    public BulkResult lastWorkingDay(@Valid @RequestBody BulkLastWorkingDayRequest req) { return bulk.lastWorkingDay(req); }

    @GetMapping("/employees/export")
    @Operation(summary = "Excel sheet of the chosen people (columns follow what your role may see)")
    public ResponseEntity<byte[]> export(@RequestParam List<Long> ids) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"employees-" + LocalDate.now() + ".xlsx\"")
                .header(HttpHeaders.CONTENT_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                .body(bulk.export(ids));
    }

    @PostMapping("/employees/merge")
    @Operation(summary = "Merge two employee records into the one kept")
    public MergeResult mergeEmployees(@Valid @RequestBody MergeRequest req) { return merge.mergeEmployees(req.keepId(), req.removeId()); }

    @PostMapping("/projects/merge")
    @Operation(summary = "Merge two projects into the one kept")
    public MergeResult mergeProjects(@Valid @RequestBody MergeRequest req) { return merge.mergeProjects(req.keepId(), req.removeId()); }

    @PostMapping("/purchase-orders/merge")
    @Operation(summary = "Merge two purchase orders into the one kept")
    public MergeResult mergeOrders(@Valid @RequestBody MergeRequest req) { return merge.mergeOrders(req.keepId(), req.removeId()); }
}
