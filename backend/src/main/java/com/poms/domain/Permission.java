package com.poms.domain;

/** What a user may change. Every signed-in user can view all data; permissions only unlock changes. */
public enum Permission {
    PROJECTS("Projects", "Create and edit projects"),
    POS("POs & Vacancies", "Create and edit purchase orders, line items and vacancies"),
    EMPLOYEES("Employees", "Onboard candidates, edit profiles, set last working days, transfers"),
    INVOICES("Invoices", "Issue invoices"),
    DELETE("Delete Records", "Permanently delete records in the areas above"),
    AUDIT("Audit Log", "View the global audit log"),
    ADMIN("Admin RBAC", "Manage users, permissions, company settings and the system date");

    private final String label;
    private final String description;

    Permission(String label, String description) { this.label = label; this.description = description; }

    public String label() { return label; }
    public String description() { return description; }
    public String authority() { return "PERM_" + name(); }
}
