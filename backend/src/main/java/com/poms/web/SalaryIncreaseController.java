package com.poms.web;

import com.poms.common.ApiException;
import com.poms.service.SalaryIncreaseService;
import com.poms.service.SalaryIncreaseService.ChangeDto;
import com.poms.service.SalaryIncreaseService.Report;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** Annual increases. Import / list / cancel: administrators only (SecurityConfig). Per-employee history: any signed-in user. */
@RestController
@RequestMapping("/api")
public class SalaryIncreaseController {

    private final SalaryIncreaseService service;

    public SalaryIncreaseController(SalaryIncreaseService service) { this.service = service; }

    /** mode=preview (default) reads only; mode=apply schedules (future date) or applies (today / past). */
    @PostMapping(value = "/salary-increases/import", consumes = "multipart/form-data")
    public Report importSheet(@RequestParam("file") MultipartFile file,
                              @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate effectiveDate,
                              @RequestParam(defaultValue = "preview") String mode) throws IOException {
        if (file.isEmpty()) throw ApiException.rule("Choose an Excel file (.xlsx).");
        String name = file.getOriginalFilename() == null ? "increases.xlsx" : file.getOriginalFilename().replaceAll("[\r\n]", "");
        try (InputStream in = file.getInputStream()) {
            return service.importSheet(in, name, effectiveDate, "apply".equalsIgnoreCase(mode));
        }
    }

    @GetMapping("/salary-increases")
    public List<ChangeDto> list(@RequestParam(defaultValue = "false") boolean includeApplied) { return service.list(includeApplied); }

    /** Cancel one scheduled increase (id) or a whole import (batch). */
    @PostMapping("/salary-increases/cancel")
    public Map<String, Integer> cancel(@RequestParam(required = false) Long id, @RequestParam(required = false) String batch) {
        if (id == null && (batch == null || batch.isBlank())) throw ApiException.rule("Say which increase or batch to cancel.");
        return Map.of("cancelled", service.cancel(id, batch));
    }

    @GetMapping("/employees/{id}/salary-changes")
    public List<ChangeDto> forEmployee(@PathVariable Long id) { return service.forEmployee(id); }

    /** Schedule a salary change on the profile: a new salary or a percentage, from the first day of a month. */
    @PostMapping("/employees/{id}/salary-changes")
    public ChangeDto schedule(@PathVariable Long id, @RequestBody com.poms.service.SalaryIncreaseService.ScheduleRequest req) { return service.schedule(id, req); }

    /** Cancel one of their scheduled (not yet applied) changes. */
    @PostMapping("/employees/{id}/salary-changes/{changeId}/cancel")
    public Map<String, Boolean> cancelOne(@PathVariable Long id, @PathVariable Long changeId) { service.cancelFor(id, changeId); return Map.of("cancelled", true); }
}
