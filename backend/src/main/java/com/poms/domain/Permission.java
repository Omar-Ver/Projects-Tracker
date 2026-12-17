package com.poms.domain;

import java.util.EnumSet;
import java.util.Set;

/**
 * What a user may do, grouped by kind:
 * <ul>
 *   <li>SECTION - which parts of the app they can open;</li>
 *   <li>FIELD - which sensitive fields they can see (hidden fields come back empty from the server);</li>
 *   <li>CHANGE - what they may create, edit or delete, plus the audit log and administration;</li>
 *   <li>NOTIFY - which notifications they get, each only together with a section it is about.</li>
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
    HIRE_WITHOUT_PO(Kind.CHANGE, "Onboard without a PO", "Onboard a candidate into a vacant position that has no PO yet; they go on the PO line when it is assigned to the position"),
    TEAMS(Kind.CHANGE, "Teams", "Set or change the team of employees and vacant positions"),
    PROJECT_SPOC(Kind.CHANGE, "Client SPOC", "Set or change the client SPOC of a project, also before it has a PO"),
    RATE_PAST(Kind.CHANGE, "Rates of past allocations", "Change the monthly rate on a PO line for people who resigned, were moved or whose allocation ended (for the whole allocation or from a date)"),
    LINE_CHARGES(Kind.CHANGE, "PO line charges", "Add charges or adjustments on a PO line without a candidate (with a reason), billed like a person on that line for a month or set dates"),
    MARK_RESIGNED(Kind.CHANGE, "Mark as resigned", "Use the Resign button on a candidate's profile to mark them as resigned before their last working day is known (they are reminded until it is set)"),
    INVOICES(Kind.CHANGE, "Invoices", "Issue invoices"),
    DELETE(Kind.CHANGE, "Delete Records", "Permanently delete records in the areas above"),
    PO_DELETE_ALL(Kind.CHANGE, "Delete a PO with everything on it", "Delete a PO added by mistake together with its assignments, invoices, cost splits, line charges and rewards. People on it stay and are flagged as needing a PO; its open positions stay without a PO"),
    AUDIT(Kind.CHANGE, "Audit Log", "View the global audit log"),
    PERSONAL_DOCS(Kind.CHANGE, "Personal documents", "See, add and remove candidates' personal documents (national ID, passport, military status...). Hidden from everyone else"),
    BLACKLIST(Kind.CHANGE, "Blacklist candidates", "Blacklist people (candidates and former employees) or take them off the blacklist. Blacklisted people can't be added again or re-hired without an approved request"),
    BLACKLIST_APPROVE(Kind.CHANGE, "Approve blacklisted re-hires", "Approve or decline requests to add or re-hire a blacklisted person; these requests come to their bell"),
    EXPORT_EXCEL(Kind.CHANGE, "Excel exports", "Download Excel sheets of employees, vacant positions and upcoming renewals (all, by project or the selected rows)"),
    ADMIN(Kind.CHANGE, "Administration", "Manage users, roles, permissions, company settings and the system date"),

    // ---- sections they can open
    SEE_DASHBOARD(Kind.SECTION, "Dashboard", "KPIs, PO and project overview, revenue and the dashboard filters"),
    SEE_PROJECTS(Kind.SECTION, "Projects", "Projects page"),
    SEE_POS(Kind.SECTION, "Purchase Orders", "Purchase orders, line items and open positions"),
    SEE_EMPLOYEES(Kind.SECTION, "Employees & Opened Positions", "Employee list, profiles and opened positions"),
    SEE_SPOC(Kind.SECTION, "Client SPOC", "Client SPOC page"),
    SEE_INVOICES(Kind.SECTION, "Monthly Invoices", "Invoices, billing sheets and their amounts"),
    SEE_REWARDS(Kind.SECTION, "Rewards", "One-time rewards"),
    SEE_REPORTS(Kind.SECTION, "Reports", "Build, chart and export reports (figures follow the fields and sections they may see)"),

    // ---- sensitive fields they can see
    SEE_SALARY(Kind.FIELD, "Current salary", "See and enter an employee's current salary"),
    SEE_POSITION_BUDGET(Kind.FIELD, "Position budget", "See and enter position budgets (employees, PO lines and vacancies)"),
    SEE_MARGINS(Kind.FIELD, "Margins", "Unit price minus budget / salary, on profiles and in reports"),
    SEE_SALARY_INCREASES(Kind.FIELD, "Salary increases", "Scheduled and applied salary increases on profiles"),
    SEE_CONTACTS(Kind.FIELD, "Contact details", "Employee email and phone number"),
    SEE_NET_REVENUE(Kind.FIELD, "Net revenue & margin", "Dashboard cards: the month's revenue after salaries and the margin over the whole PO period. Off unless ticked for someone"),
    SEE_NET_REVENUE_PEOPLE(Kind.FIELD, "Net revenue per person", "On the net revenue card, open each person's unit price, salary and margin. Needs Net revenue & margin; off unless ticked for someone"),

    // ---- notifications they get (bell); each also needs one of the sections it is about, see visibleWith()
    NOTIFY_PO_ENDING(Kind.NOTIFY, "People on closed or ending POs", "People still on a PO that is closed, has ended or ends within 30 days, and vacancies on ended POs"),
    NOTIFY_PO_LINES(Kind.NOTIFY, "PO lines running out", "PO lines that can't cover next month, or are running out of budget"),
    NOTIFY_TEMP_IDS(Kind.NOTIFY, "Temporary Employee IDs", "People who joined with a temporary Employee ID that still needs confirming"),
    NOTIFY_NO_PO(Kind.NOTIFY, "Positions waiting for a PO", "Open positions without a PO yet, and people hired before their PO arrived"),
    NOTIFY_VACANCY_FILLED(Kind.NOTIFY, "Position filled", "A vacant position was filled by a candidate. For information only: it disappears once read"),
    NOTIFY_EMPLOYEE_CHANGES(Kind.NOTIFY, "Candidate changes", "Someone else changed a candidate's profile (details, dates, PO, resignation...). For information only: it disappears once read"),
    NOTIFY_PROJECT_CHANGES(Kind.NOTIFY, "Project changes", "Someone else changed a project (details, SPOC, positions...). For information only: it disappears once read"),
    NOTIFY_HIRE_DATE(Kind.NOTIFY, "Hiring date to set", "Positions filled before the hiring date was known: a reminder every 2 days until it is set (or later, if they ask)"),
    NOTIFY_MISSING_LWD(Kind.NOTIFY, "Resigned without a last working day", "Candidates marked as resigned whose last working day still has to be set"),
    NOTIFY_LINE_OVER_LIMIT(Kind.NOTIFY, "PO line over its limit", "A PO line has billed more than its budget (also under a simulated date). Tick it for the people who must be told");

    public enum Kind { CHANGE, SECTION, FIELD, NOTIFY }

    /** For a notification: the sections that let someone receive it (any one of them). Empty for everything else. */
    public Set<Permission> visibleWith() {
        return switch (this) {
            case NOTIFY_PO_ENDING -> EnumSet.of(SEE_POS, SEE_EMPLOYEES);
            case NOTIFY_PO_LINES -> EnumSet.of(SEE_POS);
            case NOTIFY_LINE_OVER_LIMIT -> EnumSet.of(SEE_POS);
            case NOTIFY_TEMP_IDS -> EnumSet.of(SEE_EMPLOYEES);
            case NOTIFY_MISSING_LWD -> EnumSet.of(SEE_EMPLOYEES);
            case NOTIFY_HIRE_DATE -> EnumSet.of(SEE_EMPLOYEES);
            case NOTIFY_NO_PO -> EnumSet.of(SEE_POS, SEE_PROJECTS);
            case NOTIFY_VACANCY_FILLED -> EnumSet.of(SEE_EMPLOYEES, SEE_POS, SEE_PROJECTS);
            case NOTIFY_EMPLOYEE_CHANGES -> EnumSet.of(SEE_EMPLOYEES);
            case NOTIFY_PROJECT_CHANGES -> EnumSet.of(SEE_PROJECTS);
            default -> EnumSet.noneOf(Permission.class);
        };
    }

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
        // net revenue and its per-person detail are only for the people they are ticked for, never part of a preset
        for (Permission p : values()) if (p.kind != Kind.CHANGE && p != SEE_NET_REVENUE && p != SEE_NET_REVENUE_PEOPLE) out.add(p);
        return out;
    }
}
