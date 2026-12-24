package com.poms.web;

import com.poms.common.ApiException;
import com.poms.config.ResponseTimes;
import com.poms.domain.Permission;
import com.poms.security.Access;
import io.swagger.v3.oas.annotations.Operation;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** How fast the server answers. Administrators only (also in SecurityConfig). */
@RestController
@RequestMapping("/api/system/speed")
public class SpeedController {

    private final ResponseTimes times;

    public SpeedController(ResponseTimes times) { this.times = times; }

    @GetMapping
    @Operation(summary = "Response times per kind of request since the last start (administrators only)")
    public ResponseTimes.Report report() {
        if (!Access.can(Permission.ADMIN)) throw new ApiException(HttpStatus.FORBIDDEN, "Only administrators can see this.", Map.of());
        return times.report();
    }
}
