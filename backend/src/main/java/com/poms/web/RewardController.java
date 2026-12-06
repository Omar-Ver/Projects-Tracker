package com.poms.web;

import com.poms.service.RewardService;
import com.poms.web.dto.RewardDtos.RewardDto;
import com.poms.web.dto.RewardDtos.RewardRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * One-time rewards. Viewing: any signed-in user. Adding: Employees permission. Deleting: Delete + Employees
 * (see SecurityConfig: these live under /api/employees/**).
 */
@RestController
@RequestMapping("/api")
public class RewardController {

    private final RewardService service;

    public RewardController(RewardService service) { this.service = service; }

    /** All rewards (Rewards page). */
    @GetMapping("/rewards")
    public List<RewardDto> all() { return service.listAll(); }

    @GetMapping("/employees/{id}/rewards")
    public List<RewardDto> list(@PathVariable Long id) { return service.list(id); }

    @GetMapping("/employees/{id}/rewards/month-total")
    public com.poms.web.dto.RewardDtos.MonthTotal monthTotal(@PathVariable Long id, @RequestParam String month) {
        return service.monthTotal(id, month);
    }

    @PostMapping("/employees/{id}/rewards")
    @ResponseStatus(HttpStatus.CREATED)
    public RewardDto add(@PathVariable Long id, @Valid @RequestBody RewardRequest req) { return service.create(id, req); }

    @DeleteMapping("/employees/{id}/rewards/{rewardId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id, @PathVariable Long rewardId) { service.delete(id, rewardId); }
}
