package com.poms.web;

import com.poms.service.AuditService;
import com.poms.service.SeasonThemeService;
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
    private final SeasonThemeService seasons;

    public SettingsController(SettingsService settings, AuditService audit, SeasonThemeService seasons) {
        this.settings = settings; this.audit = audit; this.seasons = seasons;
    }

    @GetMapping("/settings/public")
    @Operation(summary = "Company name, logo, colour and today's festive design for the sign-in page (no sign-in needed)")
    public PublicSettings publicSettings() { return settings.publicSettings(seasons.shownKey()); }

    @GetMapping("/settings")
    public SettingsDto get() { return settings.get(); }

    @PutMapping("/settings")
    @Operation(summary = "Update company settings (administrators only)")
    public SettingsDto update(@Valid @RequestBody SettingsUpdate req) { return settings.update(req); }

    @GetMapping("/audit")
    @Operation(summary = "Global audit log, newest first (Audit Log permission)")
    public List<AuditDto> audit(@RequestParam(defaultValue = "1000") int limit) { return audit.recent(limit); }

    @GetMapping("/history")
    @Operation(summary = "Change history of one record: type = Project | PurchaseOrder | Employee | User | Invoice")
    public List<AuditDto> history(@RequestParam String type, @RequestParam Long id) {
        // a candidate's change history is a permission of its own
        if ("Employee".equals(type) && !com.poms.security.Access.can(com.poms.domain.Permission.SEE_CHANGE_HISTORY))
            throw new com.poms.common.ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "Seeing a candidate's change history needs the \"Change history\" permission.", null);
        return audit.history(type, id);
    }
}
