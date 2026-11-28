package com.poms.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;

/**
 * Server-level settings (application.yml / environment variables). Company-level preferences that
 * admins change in the UI (branding, currency, numbering...) live in {@code SettingsService} instead.
 *
 * @param allowDateSimulation hard switch: when false the System Date simulator can't be enabled from the UI
 * @param employeeIdPrefix    default Employee ID prefix until an admin changes it in Settings
 * @param adminUsername       first administrator created on an empty database
 * @param adminPassword       its password; when blank a random one is generated and printed in the log once
 * @param adminReset          recovery switch: on start, (re)creates/unlocks {@code adminUsername} as an enabled
 *                            ADMIN with {@code adminPassword} (must be set). Remove it again after use.
 */
@ConfigurationProperties(prefix = "poms")
public record AppProperties(
        boolean seedDemoData,
        String lifecycleCron,
        boolean allowDateSimulation,
        String employeeIdPrefix,
        List<String> corsOrigins,
        String adminUsername,
        String adminPassword,
        boolean adminReset,
        /* DEMO_LOGINS: creates demo accounts with one-click sign-in on the login page. Never in production. */
        boolean demoLogins
) {
    public AppProperties {
        if (employeeIdPrefix == null || employeeIdPrefix.isBlank()) employeeIdPrefix = "EMP-";
        if (corsOrigins == null) corsOrigins = List.of();
        if (adminUsername == null || adminUsername.isBlank()) adminUsername = "admin";
    }
}
