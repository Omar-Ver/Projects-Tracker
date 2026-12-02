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
    PMO("Delivery & PMO Lead", EnumSet.of(PROJECTS, POS, EMPLOYEES_ADD, EMPLOYEES_FILL, EMPLOYEES_EDIT, EMPLOYEES_RESIGN, EMPLOYEES_MOVE)),
    AUDITOR("Compliance Auditor", EnumSet.of(AUDIT)),
    VIEWER("Viewer (read-only)", EnumSet.noneOf(Permission.class)),
    CUSTOM("Custom", EnumSet.noneOf(Permission.class));

    private final String label;
    private final Set<Permission> defaults;

    UserRole(String label, Set<Permission> defaults) { this.label = label; this.defaults = defaults; }

    public String label() { return label; }
    /** The preset's change permissions; every preset except Custom also sees every section and field. */
    public Set<Permission> defaults() {
        Set<Permission> out = EnumSet.noneOf(Permission.class);
        out.addAll(defaults);
        if (this != CUSTOM) out.addAll(Permission.seeEverything());
        return out;
    }
}
