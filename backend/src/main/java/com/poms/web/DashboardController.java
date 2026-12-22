package com.poms.web;

import com.poms.service.DashboardPdfService;
import com.poms.service.OverviewService;
import com.poms.web.dto.DashboardDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** The Dashboard beside its PO totals (those are in PurchaseOrderController): revenue by month, what needs attention, dates, target, PDF. */
@RestController
@RequestMapping("/api/dashboard")
public class DashboardController {

    private final OverviewService service;
    private final DashboardPdfService pdf;

    public DashboardController(OverviewService service, DashboardPdfService pdf) { this.service = service; this.pdf = pdf; }

    @GetMapping("/money")
    @Operation(summary = "Every month of a year: billed, rewards, salaries (with Net revenue & margin) and the target")
    public MoneyYear money(DashboardFilter filter, @RequestParam(required = false) Integer year) { return service.money(filter, year); }

    @GetMapping("/overview")
    @Operation(summary = "What needs attention, dates ahead, how long each PO's money lasts, and what open positions could have billed")
    public Overview overview(DashboardFilter filter) { return service.overview(filter); }

    public record TargetRequest(@NotNull Integer year, @NotBlank @Size(max = 10) String currency, @DecimalMin("0") @Digits(integer = 14, fraction = 2) BigDecimal monthly) {}

    @PutMapping("/target")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void target(@Valid @RequestBody TargetRequest r) { service.setTarget(r.year(), r.currency(), r.monthly()); }

    public record Keys(@NotEmpty @Size(max = 1000) List<@NotBlank @Size(max = 100) String> keys) {}
    public record SnoozeRequest(@NotEmpty @Size(max = 1000) List<@NotBlank @Size(max = 100) String> keys, @NotNull LocalDate until) {}
    public record AssignRequest(@NotEmpty @Size(max = 1000) List<@NotBlank @Size(max = 100) String> keys, @NotNull Long userId, @Size(max = 500) String note) {}

    @GetMapping("/alerts/people")
    public List<OverviewService.Colleague> people() { return service.colleagues(); }

    @PostMapping("/alerts/snooze")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void snooze(@Valid @RequestBody SnoozeRequest r) { service.snooze(r.keys(), r.until()); }

    @PostMapping("/alerts/wake")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void wake(@Valid @RequestBody Keys r) { service.wake(r.keys()); }

    @PostMapping("/alerts/assign")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void assign(@Valid @RequestBody AssignRequest r) { service.assign(r.keys(), r.userId(), r.note()); }

    @PostMapping("/alerts/release")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void release(@Valid @RequestBody Keys r) { service.release(r.keys()); }

    /** view: m, q or y; month (YYYY-MM) is inside the period shown. */
    @GetMapping("/report.pdf")
    @Operation(summary = "The Dashboard on one page")
    public ResponseEntity<byte[]> report(DashboardFilter filter, @RequestParam(defaultValue = "m") String view) {
        DashboardPdfService.Pdf p = pdf.render(filter, view);
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + p.name() + "\"").body(p.bytes());
    }
}
