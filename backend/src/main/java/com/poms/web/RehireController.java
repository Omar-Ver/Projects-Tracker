package com.poms.web;

import com.poms.service.RehireService;
import com.poms.service.RehireService.PeriodDto;
import com.poms.service.RehireService.RehireRequest;
import com.poms.web.dto.EmployeeDtos.EmployeeDetail;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/employees/{id}")
@Tag(name = "Employees")
public class RehireController {
    private final RehireService service;

    public RehireController(RehireService service) { this.service = service; }

    @PostMapping("/rehire")
    @Operation(summary = "Re-hire someone who resigned or whose contract ended: a new period on the same profile, the earlier one kept")
    public EmployeeDetail rehire(@PathVariable Long id, @Valid @RequestBody RehireRequest req) { return service.rehire(id, req); }

    @GetMapping("/employment-periods")
    @Operation(summary = "Earlier employment periods of someone who was re-hired, newest first")
    public List<PeriodDto> periods(@PathVariable Long id) { return service.periods(id); }
}
