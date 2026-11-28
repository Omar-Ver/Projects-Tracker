package com.poms.web;

import com.poms.service.AuditService;
import com.poms.service.SettingsService;
import com.poms.web.dto.SettingsDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api")
@Tag(name = "Settings", description = "Company branding, regional format, numbering, access rules and the activity log")
public class SettingsController {

    private final SettingsService settings;
    private final AuditService audit;

    public SettingsController(SettingsService settings, AuditService audit) {
        this.settings = settings; this.audit = audit;
    }

    @GetMapping("/settings/public")
    @Operation(summary = "Company name, logo and colour for the sign-in page (no sign-in needed)")
    public PublicSettings publicSettings() { return settings.publicSettings(); }

    @GetMapping("/settings")
    public SettingsDto get() { return settings.get(); }

    @PutMapping("/settings")
    @Operation(summary = "Update company settings (administrators only)")
    public SettingsDto update(@Valid @RequestBody SettingsUpdate req) { return settings.update(req); }

    @GetMapping("/audit")
    @Operation(summary = "Most recent activity log entries (administrators only)")
    public List<AuditDto> audit(@RequestParam(defaultValue = "200") int limit) { return audit.recent(limit); }
}
