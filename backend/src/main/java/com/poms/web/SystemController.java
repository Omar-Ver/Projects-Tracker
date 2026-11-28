package com.poms.web;

import com.poms.service.ClockService;
import com.poms.service.LifecycleService;
import com.poms.web.dto.SystemDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/system")
@Tag(name = "System", description = "System date simulator (daily cron) and lifecycle job")
public class SystemController {

    private final ClockService clock;
    private final LifecycleService lifecycle;

    public SystemController(ClockService clock, LifecycleService lifecycle) {
        this.clock = clock; this.lifecycle = lifecycle;
    }

    @GetMapping("/date")
    public SystemDateResponse date() { return clock.describe(); }

    @PutMapping("/date")
    @Operation(summary = "Simulate a system date and immediately run the daily lifecycle job")
    public SystemDateChange simulate(@Valid @RequestBody SetDateRequest req) {
        clock.simulate(req.date());
        return new SystemDateChange(clock.describe(), lifecycle.runNow());
    }

    @DeleteMapping("/date")
    @Operation(summary = "Return to the real calendar date")
    public SystemDateChange reset() {
        clock.reset();
        return new SystemDateChange(clock.describe(), lifecycle.runNow());
    }

    @PostMapping("/lifecycle/run")
    @Operation(summary = "Run the daily Resigning -> Resigned job now")
    public LifecycleResult run() { return lifecycle.runNow(); }
}
