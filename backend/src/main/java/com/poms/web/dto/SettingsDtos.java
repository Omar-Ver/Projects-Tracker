package com.poms.web.dto;

import jakarta.validation.constraints.*;

import java.time.Instant;
import java.util.List;

/** Company settings (Settings page), public branding (sign-in page) and the activity log. */
public final class SettingsDtos {
    private SettingsDtos() {}

    public record SettingsDto(
            String companyName, String companyAddress, String logoDataUrl, String brandColor,
            String currency, String locale, String employeeIdPrefix, String invoicePrefix, String invoiceFooter,
            boolean dateSimulationEnabled,
            /* read-only: the server's ALLOW_DATE_SIMULATION switch */
            boolean dateSimulationAllowedByServer,
            List<String> brandColors, List<String> locales,
            /* full registered name for billing documents; blank = use companyName */
            String legalName,
            /* Talent Pool: both assessments needed to accept; days before a position / a candidate shows as waiting too long */
            boolean talentMandatory, int talentPositionDays, int talentCandidateDays,
            /* HH:mm, on the joining day: when an accepted candidate's globe leaves the Talent Pool */
            String talentVanishTime) {
        /** The name to print on billing documents. */
        public String billingName() { return legalName == null || legalName.isBlank() ? companyName : legalName; }
    }

    public record SettingsUpdate(
            @NotBlank(message = "Company name is required") @Size(max = 100) String companyName,
            @Size(max = 500, message = "Address is limited to 500 characters") String companyAddress,
            @Size(max = 400_000, message = "Logo is too large (max ~280 KB)") String logoDataUrl,
            @NotBlank String brandColor,
            @NotBlank @Pattern(regexp = "^[A-Za-z]{3}$", message = "Use a 3-letter ISO code, e.g. USD, EUR, EGP") String currency,
            @NotBlank String locale,
            @NotBlank @Pattern(regexp = "^[A-Za-z][A-Za-z0-9_-]{0,9}$", message = "1-10 letters/digits, may end with '-', e.g. EMP-") String employeeIdPrefix,
            @NotBlank @Pattern(regexp = "^[A-Za-z][A-Za-z0-9_-]{0,9}$", message = "1-10 letters/digits, may end with '-', e.g. INV-") String invoicePrefix,
            @Size(max = 1000, message = "Footer is limited to 1000 characters") String invoiceFooter,
            boolean dateSimulationEnabled,
            @Size(max = 150, message = "Legal name is limited to 150 characters") String legalName,
            /* not sent = unchanged */
            Boolean talentMandatory,
            @Min(value = 1, message = "At least 1 day") @Max(value = 365, message = "At most 365 days") Integer talentPositionDays,
            @Min(value = 1, message = "At least 1 day") @Max(value = 365, message = "At most 365 days") Integer talentCandidateDays,
            @Pattern(regexp = "^([01]\\d|2[0-3]):[0-5]\\d$", message = "Enter a time, e.g. 09:00") String talentVanishTime) {}

    /** What the sign-in page may show before anyone has signed in. festive: the key of the festive design that is on today, "" when none is. */
    public record PublicSettings(String companyName, String logoDataUrl, String brandColor, String festive) {}

    public record AuditDto(Long id, Instant occurredAt, String username, String action, String entityType,
                           Long entityId, String entityRef, String details,
                           /* done by a delegate acting for this user */ String onBehalfOf) {}
}
