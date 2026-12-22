package com.poms.web;

import com.poms.service.PoEndService;
import com.poms.web.dto.PoEndDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/po-end")
@Tag(name = "PO end")
public class PoEndController {
    private final PoEndService service;
    public PoEndController(PoEndService service) { this.service = service; }

    @GetMapping
    @Operation(summary = "People still working whose PO ended and who aren't billed any more, with what is left on their line")
    public List<Row> list() { return service.plan(null); }

    @PostMapping("/plan")
    @Operation(summary = "How far the money goes with these choices (saves nothing)")
    public List<Row> plan(@Valid @RequestBody Request req) { return service.plan(req.choices()); }

    @PostMapping
    @Operation(summary = "Confirm: keep invoicing the ended PO while it has money, or wait for the next PO at a temporary price")
    public Applied apply(@Valid @RequestBody Request req) { return service.apply(req.choices()); }

    @PostMapping("/employees/{id}/undo")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    @Operation(summary = "Undo what was confirmed for someone (refused once those days are invoiced)")
    public void undo(@PathVariable Long id) { service.undo(id); }
}
