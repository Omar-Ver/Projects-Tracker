package com.poms.domain;

import java.util.EnumSet;
import java.util.Set;

/**
 * What a user may do, grouped by kind:
 * <ul>
 *   <li>SECTION - which parts of the app they can open;</li>
 *   <li>FIELD - which sensitive fields they can see (hidden fields come back empty from the server);</li>
 *   <li>CHANGE - what they may create, edit or delete, plus the audit log and administration.</li>
 * </ul>
 * Administrators can always see everything.
 */
public enum Permission {
    // ---- what they may change
    PROJECTS(Kind.CHANGE, "Projects", "Create and edit projects"),
    POS(Kind.CHANGE, "POs & Vacancies", "Create and edit purchase orders, line items and vacancies"),
    EMPLOYEES_ADD(Kind.CHANGE, "Add new candidates", "Onboard someone on a free PO line slot (and record people who already left)"),
    EMPLOYEES_FILL(Kind.CHANGE, "Fill vacant positions", "Onboard someone into an open vacancy, or as the replacement for a leaver"),
    EMPLOYEES_EDIT(Kind.CHANGE, "Edit employee profiles", "Edit details and HR fields, bulk edit, add past PO work, rewards"),
    EMPLOYEES_RESIGN(Kind.CHANGE, "Resignations & renewals", "Set or change last working days, renew or end contracts"),
    EMPLOYEES_MOVE(Kind.CHANGE, "Re-allocate employees", "Assign or move someone to another PO line"),
    COST_SPLIT(Kind.CHANGE, "Split cost across PO lines", "From a candidate's profile, bill their unit price across several POs / line items for a month or a period"),
    VACANCY_LINKS(Kind.CHANGE, "Vacancy replacing / filled by", "Set or change whom a vacant position replaces and who filled it (closes or re-opens it and links both people)"),
    INVOICES(Kind.CHANGE, "Invoices", "Issue invoices"),
    DELETE(Kind.CHANGE, "Delete Records", "Permanently delete records in the areas above"),
    AUDIT(Kind.CHANGE, "Audit Log", "View the global audit log"),
    EXPORT_EXCEL(Kind.CHANGE, "Excel exports", "Download Excel sheets of employees, vacant positions and upcoming renewals (all, by project or the selected rows)"),
    ADMIN(Kind.CHANGE, "Administration", "Manage users, roles, permissions, company settings and the system date"),

    // ---- sections they can open
    SEE_DASHBOARD(Kind.SECTION, "Dashboard", "KPIs, PO and project overview, revenue and the dashboard filters"),
    SEE_PROJECTS(Kind.SECTION, "Projects", "Projects page"),
    SEE_POS(Kind.SECTION, "Purchase Orders", "Purchase orders, line items and open positions"),
    SEE_EMPLOYEES(Kind.SECTION, "Employees | Candidates", "Employee list, profiles and vacancies"),
    SEE_SPOC(Kind.SECTION, "Project SPOC", "Project SPOC page"),
    SEE_INVOICES(Kind.SECTION, "Monthly Invoices", "Invoices, billing sheets and their amounts"),
    SEE_REWARDS(Kind.SECTION, "Rewards", "One-time rewards"),
    SEE_REPORTS(Kind.SECTION, "Reports", "Build, chart and export reports (figures follow the fields and sections they may see)"),

    // ---- sensitive fields they can see
    SEE_SALARY(Kind.FIELD, "Current salary", "See and enter an employee's current salary"),
    SEE_POSITION_BUDGET(Kind.FIELD, "Position budget", "See and enter position budgets (employees, PO lines and vacancies)"),
    SEE_MARGINS(Kind.FIELD, "Margins", "Unit price minus budget / salary, on profiles and in reports"),
    SEE_SALARY_INCREASES(Kind.FIELD, "Salary increases", "Scheduled and applied salary increases on profiles"),
    SEE_CONTACTS(Kind.FIELD, "Contact details", "Employee email and phone number");

    public enum Kind { CHANGE, SECTION, FIELD }

    private final Kind kind;
    private final String label;
    private final String description;

    Permission(Kind kind, String label, String description) { this.kind = kind; this.label = label; this.description = description; }

    public Kind kind() { return kind; }
    public String label() { return label; }
    public String description() { return description; }
    public String authority() { return "PERM_" + name(); }

    /** Every section and field: what each built-in preset sees (they differ only in what they may change). */
    public static Set<Permission> seeEverything() {
        Set<Permission> out = EnumSet.noneOf(Permission.class);
        for (Permission p : values()) if (p.kind != Kind.CHANGE) out.add(p);
        return out;
    }
}
