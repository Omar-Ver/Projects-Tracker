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
    private final com.poms.security.ClientVisibility visibility;

    public SystemController(ClockService clock, LifecycleService lifecycle, com.poms.security.ClientVisibility visibility) {
        this.clock = clock; this.lifecycle = lifecycle; this.visibility = visibility;
    }

    private static String me() { return com.poms.service.AuditService.currentUser(); }

    /** For someone on a simulated date: what it would do by then. The job covers everyone; the answer names only people this user may see. */
    private LifecycleResult runJob() {
        java.time.LocalDate mine = clock.simulatedBy(me());
        LifecycleResult r = mine != null ? lifecycle.preview(mine) : lifecycle.runNow();
        return new LifecycleResult(r.runDate(), visibility.withoutHidden(r.resignedEmployeeIds()), visibility.withoutHidden(r.messages()));
    }

    @GetMapping("/date")
    public SystemDateResponse date() { return clock.describe(); }

    @PutMapping("/date")
    @Operation(summary = "Look at the app as of another day, for yourself only; answers what the daily job will have done by then")
    public SystemDateChange simulate(@Valid @RequestBody SetDateRequest req) {
        clock.simulate(me(), req.date());
        return new SystemDateChange(clock.describe(), runJob());
    }

    @DeleteMapping("/date")
    @Operation(summary = "Go back to the real date")
    public SystemDateChange reset() {
        clock.reset(me());
        return new SystemDateChange(clock.describe(), runJob());
    }

    @PostMapping("/lifecycle/run")
    @Operation(summary = "Run the daily Resigning -> Resigned job now")
    public LifecycleResult run() { return runJob(); }
}
