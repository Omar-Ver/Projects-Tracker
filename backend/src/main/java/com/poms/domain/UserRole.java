package com.poms.domain;

import java.util.EnumSet;
import java.util.Set;

import static com.poms.domain.Permission.*;

/**
 * Role presets. A role fills in a default set of permissions, which an administrator can then
 * toggle individually (the user then shows as "Custom" only if no preset matches).
 */
public enum UserRole {
    ADMIN("Administrator", EnumSet.allOf(Permission.class)),
    FINANCE("Finance & Billing Manager", EnumSet.of(POS, INVOICES, AUDIT)),
    PMO("Delivery & PMO Lead", EnumSet.of(PROJECTS, POS, EMPLOYEES)),
    AUDITOR("Compliance Auditor", EnumSet.of(AUDIT)),
    VIEWER("Viewer (read-only)", EnumSet.noneOf(Permission.class)),
    CUSTOM("Custom", EnumSet.noneOf(Permission.class));

    private final String label;
    private final Set<Permission> defaults;

    UserRole(String label, Set<Permission> defaults) { this.label = label; this.defaults = defaults; }

    public String label() { return label; }
    public Set<Permission> defaults() { return EnumSet.copyOf(defaults.isEmpty() ? EnumSet.noneOf(Permission.class) : defaults); }
}
