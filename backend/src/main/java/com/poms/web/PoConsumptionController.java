package com.poms.web;

import com.poms.service.PoConsumptionService;
import com.poms.service.PoConsumptionService.Consumption;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.*;

/** A PO's budget consumption month by month (read-only, anyone who can see purchase orders). */
@RestController
@RequestMapping("/api/purchase-orders")
@Tag(name = "Purchase orders")
public class PoConsumptionController {

    private final PoConsumptionService service;

    public PoConsumptionController(PoConsumptionService service) { this.service = service; }

    @GetMapping("/{id}/consumption")
    @Operation(summary = "Month-by-month consumption, plan, invoiced amounts and breakdown by line and person")
    public Consumption consumption(@PathVariable Long id) { return service.consumption(id); }
}
