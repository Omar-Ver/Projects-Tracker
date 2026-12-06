package com.poms.web;

import com.poms.service.CostSplitService;
import com.poms.web.dto.CostSplitDtos.*;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Cost splits on a candidate's profile. Viewing: any signed-in user. Adding, ending early or cancelling:
 * "Split cost across PO lines" (see SecurityConfig).
 */
@RestController
@RequestMapping("/api/employees/{id}/cost-splits")
public class CostSplitController {

    private final CostSplitService service;

    public CostSplitController(CostSplitService service) { this.service = service; }

    @GetMapping
    public List<CostSplitDto> list(@PathVariable Long id) { return service.list(id); }

    @GetMapping("/options")
    public Options options(@PathVariable Long id) { return service.options(id); }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CostSplitDto create(@PathVariable Long id, @Valid @RequestBody CostSplitRequest req) { return service.create(id, req); }

    @PutMapping("/{splitId}/stop")
    public CostSplitDto stop(@PathVariable Long id, @PathVariable Long splitId, @Valid @RequestBody StopRequest req) {
        return service.stop(id, splitId, req);
    }

    @PostMapping("/{splitId}/cancel")
    public CostSplitDto cancel(@PathVariable Long id, @PathVariable Long splitId, @Valid @RequestBody CancelRequest req) {
        return service.cancel(id, splitId, req);
    }
}
