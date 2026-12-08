package com.poms.web;

import com.poms.service.LineChargeService;
import com.poms.web.dto.LineChargeDtos.LineChargeDto;
import com.poms.web.dto.LineChargeDtos.LineChargeRequest;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Charges / adjustments on a PO line without a candidate (adding and removing them needs "PO line charges"). */
@RestController
@RequestMapping("/api/purchase-orders/{id}")
public class LineChargeController {
    private final LineChargeService service;

    public LineChargeController(LineChargeService service) { this.service = service; }

    @GetMapping("/line-charges")
    @Operation(summary = "Charges and adjustments billed on this PO's lines without a candidate")
    public List<LineChargeDto> list(@PathVariable Long id) { return service.forPo(id); }

    @PostMapping("/line-items/{lineId}/charges")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Bill a charge on a line without a candidate: an amount per month over a period, with a reason")
    public LineChargeDto add(@PathVariable Long id, @PathVariable Long lineId, @Valid @RequestBody LineChargeRequest req) {
        return service.add(id, lineId, req);
    }

    @DeleteMapping("/line-charges/{chargeId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Remove a line charge (issued invoices keep it)")
    public void delete(@PathVariable Long id, @PathVariable Long chargeId) { service.delete(id, chargeId); }
}
