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
    FINANCE("Finance & Billing Manager", EnumSet.of(PO_EDIT, PO_LINES, PO_PRICES, POSITIONS, POSITION_PO, SPOC_DIRECTORY, INVOICES, AUDIT)),
    PMO("Delivery & PMO Lead", EnumSet.of(PROJECTS, PO_EDIT, PO_LINES, PO_PRICES, POSITIONS, POSITION_PO, SPOC_DIRECTORY,
            EMPLOYEES_ADD, EMPLOYEES_FILL, EMPLOYEES_RESIGN, EMPLOYEES_MOVE,
            EDIT_NAME_ID, EDIT_CONTACTS, EDIT_HR, EDIT_SKILLS, EMPLOYEE_NOTES, EDIT_SALARY, EDIT_BUDGET, BULK_EDIT, EMPLOYEE_FILES, PAST_PO_WORK, REWARDS_EDIT)),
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
