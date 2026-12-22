package com.poms.web;

import com.poms.service.DashboardService;
import com.poms.service.PurchaseOrderService;
import com.poms.service.PoFileParserService;
import com.poms.web.dto.DashboardDtos.DashboardFilter;
import com.poms.web.dto.DashboardDtos.DashboardResponse;
import com.poms.web.dto.PoDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api")
@Tag(name = "Projects, POs & Dashboard")
public class PurchaseOrderController {

    private final PurchaseOrderService service;
    private final DashboardService dashboard;
    private final PoFileParserService parser;

    private final com.poms.service.PeriodReviewService periods;

    public PurchaseOrderController(PurchaseOrderService service, DashboardService dashboard, PoFileParserService parser,
                                   com.poms.service.PeriodReviewService periods) {
        this.service = service; this.dashboard = dashboard; this.parser = parser; this.periods = periods;
    }

    @GetMapping("/dashboard/period")
    @Operation(summary = "What happened between two days (a quarter or any from-to): people, POs, positions, invoices and changes. The system date is not moved.")
    public com.poms.service.PeriodReviewService.PeriodReview period(@RequestParam java.time.LocalDate from, @RequestParam java.time.LocalDate to,
                                                                   @RequestParam(required = false) String project) {
        return periods.review(from, to, project == null ? java.util.List.of() : java.util.Arrays.asList(project.split(",")));
    }

    @GetMapping("/dashboard")
    @Operation(summary = "PO dashboard; all KPIs are recalculated for the filtered dataset")
    public DashboardResponse dashboard(@RequestParam(required = false) String q,
                                       @RequestParam(required = false) String poNumber,
                                       @RequestParam(required = false) String project,
                                       @RequestParam(required = false) String lineItem,
                                       @RequestParam(required = false) String employeeId,
                                       @RequestParam(required = false) String status,
                                       @RequestParam(required = false) String month,
                                       @RequestParam(required = false) String spoc,
                                       @RequestParam(required = false) String client) {
        return dashboard.build(new DashboardFilter(q, poNumber, project, lineItem, employeeId, status, month, spoc, client));
    }

    @GetMapping("/dashboard/revenue-year")
    @Operation(summary = "Revenue for the year so far (January to this month), month by month, for the same filters as the dashboard")
    public com.poms.web.dto.DashboardDtos.YearRevenue revenueYear(@RequestParam(required = false) String q,
                                       @RequestParam(required = false) String poNumber,
                                       @RequestParam(required = false) String project,
                                       @RequestParam(required = false) String lineItem,
                                       @RequestParam(required = false) String employeeId,
                                       @RequestParam(required = false) String status,
                                       @RequestParam(required = false) String spoc,
                                       @RequestParam(required = false) String client) {
        return dashboard.yearRevenue(new DashboardFilter(q, poNumber, project, lineItem, employeeId, status, null, spoc, client));
    }

    @GetMapping("/dashboard/net-revenue")
    @Operation(summary = "The month's revenue after salaries: per person, billed amount minus current salary over the same days (needs Net revenue & margin; people need Net revenue per person)")
    public com.poms.web.dto.DashboardDtos.NetRevenue netRevenue(@RequestParam(required = false) String q,
                                       @RequestParam(required = false) String poNumber,
                                       @RequestParam(required = false) String project,
                                       @RequestParam(required = false) String lineItem,
                                       @RequestParam(required = false) String employeeId,
                                       @RequestParam(required = false) String status,
                                       @RequestParam(required = false) String month,
                                       @RequestParam(required = false) String spoc,
                                       @RequestParam(required = false) String client) {
        return dashboard.netRevenue(new DashboardFilter(q, poNumber, project, lineItem, employeeId, status, month, spoc, client));
    }

    @GetMapping("/projects")
    public List<ProjectDto> projects() { return service.listProjects(); }

    @PostMapping("/projects")
    @ResponseStatus(HttpStatus.CREATED)
    public ProjectDto createProject(@Valid @RequestBody ProjectRequest req) { return service.createProject(req); }

    @PutMapping("/projects/{id}")
    public ProjectDto updateProject(@PathVariable Long id, @Valid @RequestBody ProjectRequest req) {
        return service.updateProject(id, req);
    }

    @DeleteMapping("/projects/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Delete a project that has no purchase orders")
    public void deleteProject(@PathVariable Long id) { service.deleteProject(id); }

    @GetMapping("/purchase-orders")
    public List<PurchaseOrderDto> orders() { return service.listOrders(); }

    @PutMapping("/purchase-orders/{id}")
    @Operation(summary = "Edit a PO header (number, project, period, currency)")
    public PurchaseOrderDto updateOrder(@PathVariable Long id, @Valid @RequestBody PurchaseOrderUpdateRequest req) {
        return service.updateOrder(id, req);
    }

    @DeleteMapping("/purchase-orders/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Delete a PO that was never staffed or invoiced (otherwise close it)")
    public void deleteOrder(@PathVariable Long id) { service.deleteOrder(id); }

    @GetMapping("/purchase-orders/{id}/delete-everything")
    @Operation(summary = "What deleting this PO with everything on it would remove, and who would need a PO")
    public PurchaseOrderService.PurgeImpact purgeImpact(@PathVariable Long id) { return service.purgeImpact(id); }

    @PostMapping("/purchase-orders/{id}/delete-everything")
    @Operation(summary = "Delete a PO added by mistake with its allocations, invoices, splits, charges and rewards (people stay, flagged as needing a PO)")
    public PurchaseOrderService.PurgeImpact deleteEverything(@PathVariable Long id, @RequestBody java.util.Map<String, String> body) {
        return service.deleteWithEverything(id, body == null ? null : body.get("confirm"));
    }

    @PutMapping("/purchase-orders/{id}/line-items/{lineId}")
    @Operation(summary = "Edit a line item (rate, headcount, budget...)")
    public PurchaseOrderDto updateLine(@PathVariable Long id, @PathVariable Long lineId, @Valid @RequestBody LineItemUpdateRequest req) {
        return service.updateLineItem(id, lineId, req);
    }

    @PutMapping("/purchase-orders/{id}/assignments/{assignmentId}/rate")
    @Operation(summary = "Change one person's monthly rate on a line (whole period, or from a date)")
    public PurchaseOrderDto assignmentRate(@PathVariable Long id, @PathVariable Long assignmentId, @Valid @RequestBody AssignmentRateRequest req) {
        return service.changeAssignmentRate(id, assignmentId, req);
    }

    @GetMapping("/purchase-orders/{id}/position-budget-suggestions")
    @Operation(summary = "Per line: position budgets already used for the same role (or rate) on other POs")
    public java.util.Map<Long, List<PurchaseOrderService.BudgetSuggestion>> positionBudgetSuggestions(@PathVariable Long id) {
        return service.positionBudgetSuggestions(id);
    }

    @PutMapping("/purchase-orders/{id}/line-items/{lineId}/position-budget")
    @Operation(summary = "Set a line's position budget")
    public PurchaseOrderDto linePositionBudget(@PathVariable Long id, @PathVariable Long lineId, @Valid @RequestBody PositionBudgetRequest req) {
        return service.setLinePositionBudget(id, lineId, req.positionBudget());
    }

    @PostMapping(value = "/purchase-orders/parse-file", consumes = "multipart/form-data")
    @Operation(summary = "Read a PO file (Ariba .htm/.pdf, Excel/CSV) into New PO form fields; nothing is saved")
    public PoFileParserService.ParsedPo parseFile(@RequestParam("file") org.springframework.web.multipart.MultipartFile file,
                                                  @RequestParam(value = "instructions", required = false) String instructions) {
        return parser.parse(file, instructions);
    }

    @PutMapping("/purchase-orders/{id}/from-file")
    @Operation(summary = "Update an existing PO from a file: header where given, lines matched by line number (updated or added)")
    public PurchaseOrderDto updateFromFile(@PathVariable Long id, @Valid @RequestBody PoFileUpdateRequest req) {
        return service.updateFromFile(id, req);
    }

    @PutMapping("/purchase-orders/{id}/assignments/{assignmentId}/start-date")
    @Operation(summary = "Change the date a person started on a line")
    public PurchaseOrderDto assignmentStart(@PathVariable Long id, @PathVariable Long assignmentId, @Valid @RequestBody AssignmentStartRequest req) {
        return service.changeAssignmentStart(id, assignmentId, req.startDate());
    }

    @PutMapping("/purchase-orders/{id}/assignments/{assignmentId}/period")
    @Operation(summary = "Change a person's start (and, for time that has ended, end) date on a line")
    public PurchaseOrderDto assignmentPeriod(@PathVariable Long id, @PathVariable Long assignmentId,
                                             @Valid @RequestBody com.poms.web.dto.PoDtos.AssignmentPeriodRequest req) {
        return service.changeAssignmentPeriod(id, assignmentId, req.startDate(), req.endDate());
    }

    @PostMapping("/vacancies")
    @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    @Operation(summary = "Open a vacant position on a project; the PO line is optional (PO not received yet)")
    public com.poms.web.dto.EmployeeDtos.VacancyDto createVacancy(@Valid @RequestBody VacancyCreateRequest req) {
        return service.createVacancy(req);
    }

    @PutMapping("/vacancies/{id}/po")
    @Operation(summary = "Put a position that is missing its PO on a PO line")
    public com.poms.web.dto.EmployeeDtos.VacancyDto assignVacancyPo(@PathVariable Long id, @Valid @RequestBody VacancyPoRequest req) {
        return service.assignVacancyPo(id, req);
    }

    @PutMapping("/purchase-orders/{id}/vacancies/{vacancyId}/rate")
    public PurchaseOrderDto vacancyRate(@PathVariable Long id, @PathVariable Long vacancyId, @Valid @RequestBody VacancyRateRequest req) {
        return service.changeVacancyRate(id, vacancyId, req);
    }

    @DeleteMapping("/purchase-orders/{id}/line-items/{lineId}")
    @Operation(summary = "Delete a line item that has no employee or vacancy history")
    public PurchaseOrderDto deleteLine(@PathVariable Long id, @PathVariable Long lineId) {
        return service.deleteLineItem(id, lineId);
    }

    @GetMapping("/purchase-orders/{id}")
    public PurchaseOrderDto order(@PathVariable Long id) { return service.getOrder(id); }

    @PostMapping("/purchase-orders")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create a PO with its line items")
    public PurchaseOrderDto createOrder(@Valid @RequestBody PurchaseOrderRequest req) { return service.createOrder(req); }

    @PostMapping("/purchase-orders/{id}/line-items")
    @ResponseStatus(HttpStatus.CREATED)
    public PurchaseOrderDto addLine(@PathVariable Long id, @Valid @RequestBody LineItemRequest req) {
        return service.addLineItem(id, req);
    }

    @PutMapping("/purchase-orders/spoc")
    @Operation(summary = "Set or clear the SPOC on several POs at once")
    public List<PurchaseOrderDto> assignSpoc(@Valid @RequestBody SpocAssignRequest req) { return service.assignSpoc(req); }

    @PatchMapping("/purchase-orders/{id}/status")
    public PurchaseOrderDto status(@PathVariable Long id, @Valid @RequestBody StatusRequest req) {
        return service.setStatus(id, req.status());
    }

    @GetMapping("/allocation-options")
    @Operation(summary = "Free PO line item slots and open vacancies a new hire can be assigned to")
    public List<AllocationOption> allocationOptions(@RequestParam(defaultValue = "false") boolean includeFull,
                                                    @RequestParam(defaultValue = "false") boolean forHistory,
                                                    /* also positions without a PO yet (only with "Onboard without a PO") */
                                                    @RequestParam(defaultValue = "false") boolean withoutPo) {
        return service.allocationOptions(includeFull, forHistory, withoutPo);
    }

    @GetMapping("/po-lines/{lineItemId}/occupancy")
    @Operation(summary = "People on a PO line and its open vacancies (to ask whether a new hire replaces someone)")
    public LineOccupancy lineOccupancy(@PathVariable Long lineItemId) { return service.lineOccupancy(lineItemId); }
}
