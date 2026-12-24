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
    // ---- what they may change, by area (each can be given on its own)
    // projects & clients
    PROJECTS(Kind.CHANGE, Area.PROJECTS, "Clients & projects", "Create and edit clients and their projects"),
    CLIENT_ACCESS(Kind.CHANGE, Area.PROJECTS, "Client visibility", "Choose which users can see a client (everyone, or only the people picked), for the clients they can see themselves"),
    PROJECT_SPOC(Kind.CHANGE, Area.PROJECTS, "Project's client SPOC", "Set or change the client SPOC of a project, also before it has a PO"),
    SPOC_DIRECTORY(Kind.CHANGE, Area.PROJECTS, "Client SPOC profiles", "Create and edit client SPOC profiles (phone, job title, notes) and the SPOC named on POs"),

    // POs & positions
    PO_EDIT(Kind.CHANGE, Area.POS, "Create & edit POs", "Create purchase orders (also from a file), change their number, dates, currency, client and status"),
    PO_LINES(Kind.CHANGE, Area.POS, "PO line items", "Add and edit line items on a PO: description, monthly rate, headcount, position budget"),
    PO_PRICES(Kind.CHANGE, Area.POS, "Unit prices & billing dates", "A special unit price for a person, the rate of current allocations and open positions, and when billing on a PO line starts or ends"),
    POSITIONS(Kind.CHANGE, Area.POS, "Open & manage positions", "Open vacant positions, edit them, put them on hold, resume or cancel them"),
    POSITION_DELETE(Kind.CHANGE, Area.POS, "Delete open positions", "Permanently delete a position that is open or on hold, e.g. one added by mistake (cancelling keeps it in the list with its reason)"),
    POSITION_PO(Kind.CHANGE, Area.POS, "Assign a PO to a position", "Put a position (or someone hired before their PO arrived) on a PO line"),
    VACANCY_LINKS(Kind.CHANGE, Area.POS, "Vacancy replacing / filled by", "Set or change whom a vacant position replaces and who filled it (closes or re-opens it and links both people)"),
    RATE_PAST(Kind.CHANGE, Area.POS, "Rates of past allocations", "Change the monthly rate on a PO line for people who resigned, were moved or whose allocation ended (for the whole allocation or from a date)"),
    LINE_CHARGES(Kind.CHANGE, Area.POS, "PO line charges", "Add charges or adjustments on a PO line without a candidate (with a reason), billed like a person on that line for a month or set dates"),
    PO_DELETE_ALL(Kind.CHANGE, Area.POS, "Delete a PO with everything on it", "Delete a PO added by mistake together with its assignments, invoices, cost splits, line charges and rewards. People on it stay and are flagged as needing a PO; its open positions stay without a PO"),

    // hiring, moves & leaving
    EMPLOYEES_ADD(Kind.CHANGE, Area.HIRING, "Add new candidates", "Onboard someone on a free PO line slot (and record people who already left)"),
    EMPLOYEES_FILL(Kind.CHANGE, Area.HIRING, "Fill vacant positions", "Onboard someone into an open vacancy, or as the replacement for a leaver"),
    HIRE_WITHOUT_PO(Kind.CHANGE, Area.HIRING, "Onboard without a PO", "Onboard a candidate into a vacant position that has no PO yet; they go on the PO line when it is assigned to the position"),
    EMPLOYEES_MOVE(Kind.CHANGE, Area.HIRING, "Re-allocate employees", "Assign or move someone to another PO line"),
    COST_SPLIT(Kind.CHANGE, Area.HIRING, "Split cost across PO lines", "From a candidate's profile, bill their unit price across several POs / line items for a month or a period"),
    EMPLOYEES_RESIGN(Kind.CHANGE, Area.HIRING, "Resignations & renewals", "Set or change last working days, resignation dates and reasons, renew or end contracts"),
    MARK_RESIGNED(Kind.CHANGE, Area.HIRING, "Mark as resigned", "Use the Resign button on a candidate's profile to mark them as resigned before their last working day is known (they are reminded until it is set)"),
    BLACKLIST(Kind.CHANGE, Area.HIRING, "Blacklist candidates", "Blacklist people (candidates and former employees) or take them off the blacklist. Blacklisted people can't be added again or re-hired without an approved request"),
    BLACKLIST_APPROVE(Kind.CHANGE, Area.HIRING, "Approve blacklisted re-hires", "Approve or decline requests to add or re-hire a blacklisted person; these requests come to their bell"),

    // the Talent Pool (seeing it is a section of its own)
    TALENT_EDIT(Kind.CHANGE, Area.HIRING, "Talent Pool: add & assess", "Add candidates from their CV, put them on positions or in the pipeline, and record the technical interview and HR assessment"),
    TALENT_DECIDE(Kind.CHANGE, Area.HIRING, "Talent Pool: accept & reject", "Accept candidates for a position, reject, discard or delete them. Hiring them still needs \"Fill vacant positions\""),

    // candidate profiles: each group of fields on its own, so HR can edit HR details without touching anything else
    EDIT_NAME_ID(Kind.CHANGE, Area.PROFILES, "Name & Employee ID", "Full name, short name and the Employee ID (HR code), including confirming a temporary one"),
    EDIT_CONTACTS(Kind.CHANGE, Area.PROFILES, "Contact details", "Email, work e-mail and phone number"),
    EDIT_HR(Kind.CHANGE, Area.PROFILES, "HR details", "Job title, seniority, hire date, contract end date, recruiter and notice period"),
    EDIT_SKILLS(Kind.CHANGE, Area.PROFILES, "Skills & experience", "Skills and years of experience"),
    EMPLOYEE_NOTES(Kind.CHANGE, Area.PROFILES, "Add notes", "Add notes to a candidate's profile. Each note can be changed by whoever wrote it for 48 hours, then it is fixed"),
    EDIT_SALARY(Kind.CHANGE, Area.PROFILES, "Salary", "Change the current salary and schedule salary changes"),
    EDIT_BUDGET(Kind.CHANGE, Area.PROFILES, "Position budget of a person", "Change the position budget on a candidate's profile"),
    TEAMS(Kind.CHANGE, Area.PROFILES, "Teams", "Set or change the team of employees and vacant positions"),
    BULK_EDIT(Kind.CHANGE, Area.PROFILES, "Bulk edit", "Change fields for many people at once from the Employees list (each field still needs its own permission above)"),
    EMPLOYEE_FILES(Kind.CHANGE, Area.PROFILES, "Files & CVs", "Attach, rename and remove files on profiles (CVs, offers, e-mails) and choose the CV"),
    PERSONAL_DOCS(Kind.CHANGE, Area.PROFILES, "Personal documents", "See, add and remove candidates' personal documents (national ID, passport, military status...). Hidden from everyone else"),
    PAST_PO_WORK(Kind.CHANGE, Area.PROFILES, "Past PO work", "Record PO work that wasn't entered at the time, and correct those entries"),
    REWARDS_EDIT(Kind.CHANGE, Area.PROFILES, "Rewards", "Add one-time rewards to people"),

    // billing
    INVOICES(Kind.CHANGE, Area.BILLING, "Invoices", "Issue invoices"),

    REVENUE_TARGET(Kind.CHANGE, Area.BILLING, "Revenue target", "Set the company's monthly revenue target shown on the Dashboard"),

    // records & administration
    DELETE(Kind.CHANGE, Area.ADMIN, "Delete Records", "Permanently delete records in the areas they may change"),
    EXPORT_EXCEL(Kind.CHANGE, Area.ADMIN, "Excel exports", "Download Excel sheets of employees, vacant positions and upcoming renewals (all, by project or the selected rows)"),
    AUDIT(Kind.CHANGE, Area.ADMIN, "Audit Log", "View the global audit log"),
    SIMULATE_DATE(Kind.CHANGE, Area.ADMIN, "Simulate the system date", "Look at the app as of another day from the top bar, while the simulator is on (Settings). Only they see that date, and they can't save changes meanwhile"),
    DELEGATE(Kind.CHANGE, Area.ADMIN, "Delegate my permissions", "From their own profile, lend some of their permissions to another user for a period (e.g. while on leave). What that user does with them is recorded as on their behalf"),
    USER_TITLES(Kind.CHANGE, Area.ADMIN, "Users' titles", "Set the title of any user (e.g. Senior Recruiter). A title is only a label: it is separate from the role and gives no access"),
    OWN_TITLE(Kind.CHANGE, Area.ADMIN, "Own profile title", "Change their own title on their profile page"),
    ADMIN(Kind.CHANGE, Area.ADMIN, "Administration", "Manage users, roles, permissions, company settings and the system date"),

    // ---- sections they can open
    SEE_DASHBOARD(Kind.SECTION, "Dashboard", "KPIs, PO and project overview, revenue and the dashboard filters"),
    // the Dashboard's three parts, each shown only to those it is given to (with "Dashboard")
    SEE_DASH_SUMMARY(Kind.SECTION, "Dashboard · Summary", "The top of the Dashboard: month revenue, year so far, PO value, utilized, remaining and headcount cards"),
    SEE_DASH_PROJECTS(Kind.SECTION, "Dashboard · By project", "The Dashboard's By project table"),
    SEE_DASH_POS(Kind.SECTION, "Dashboard · Purchase orders & line items", "The Dashboard's purchase orders and their line items"),
    SEE_PROJECTS(Kind.SECTION, "Clients", "Clients page: each client's projects, SPOCs, POs and staff"),
    SEE_POS(Kind.SECTION, "Purchase Orders", "Purchase orders, line items and open positions"),
    SEE_EMPLOYEES(Kind.SECTION, "Employees & Opened Positions", "Employee list, profiles and opened positions"),
    SEE_TALENT(Kind.SECTION, "Talent Pool", "Candidates who passed the internal interviews, and the open positions they are for. Off unless ticked for someone"),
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
    SEE_UNIT_PRICE(Kind.FIELD, "Unit prices", "What each person and vacant position is billed per month (profiles, the Employees list, positions, reports and Excel sheets). Margins need it too"),
    SEE_ACTIVE_PO(Kind.FIELD, "Current active PO", "The \"Current active PO\" card on a candidate's profile: PO, line, project and since when"),
    SEE_PO_HISTORY(Kind.FIELD, "PO history log", "The PO history log on a candidate's profile: earlier POs, lines, dates and rates"),
    SEE_CHANGE_HISTORY(Kind.FIELD, "Change history", "The change history of a candidate's profile: who changed what, and when"),
    SEE_PROFILE_UPDATES(Kind.FIELD, "Profile updates", "The \"Profile updates\" card on a candidate's profile: the latest change to each field"),
    SEE_FILES(Kind.FIELD, "Files & CVs on profiles", "The Files card on a candidate's profile (CVs, offers, e-mails): open, preview and download them. Off unless ticked for someone; attaching files needs \"Files & CVs\" too"),
    SEE_TALENT_FAREWELL(Kind.FIELD, "Talent Pool: joining animation", "See, once, a position's bubble vanish on the day its candidate joins. Without it the bubble is simply gone. Needs Talent Pool; off unless ticked for someone"),
    SEE_UPDATE_TAGS(Kind.FIELD, "Who updated a field", "The small \"updated by … on …\" tag next to a field after someone changes it. Off unless ticked for someone"),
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

    /** Where a change permission belongs, to list them by area. */
    public enum Area {
        PROJECTS("Projects & clients"), POS("POs & positions"), HIRING("Hiring, moves & leaving"),
        PROFILES("Candidate profiles"), BILLING("Billing"), ADMIN("Records & administration");
        private final String label;
        Area(String label) { this.label = label; }
        public String label() { return label; }
    }

    /** The profile permissions: any one of them opens the Edit window (each field is then checked on its own). */
    public static final Set<Permission> PROFILE_EDITS = EnumSet.of(EDIT_NAME_ID, EDIT_CONTACTS, EDIT_HR, EDIT_SKILLS, EDIT_SALARY, EDIT_BUDGET, TEAMS);

    /** A change permission that does nothing without a field: e.g. changing the salary needs seeing it. */
    public Set<Permission> needs() {
        return switch (this) {
            case EDIT_SALARY -> EnumSet.of(SEE_SALARY);
            case EDIT_CONTACTS -> EnumSet.of(SEE_CONTACTS);
            case EDIT_BUDGET -> EnumSet.of(SEE_POSITION_BUDGET);
            case PO_PRICES, RATE_PAST -> EnumSet.of(SEE_UNIT_PRICE);
            case EMPLOYEE_FILES -> EnumSet.of(SEE_FILES);
            case CLIENT_ACCESS -> EnumSet.of(SEE_PROJECTS);
            case TALENT_EDIT, TALENT_DECIDE, SEE_TALENT_FAREWELL -> EnumSet.of(SEE_TALENT);
            case REVENUE_TARGET -> EnumSet.of(SEE_DASH_SUMMARY);
            default -> EnumSet.noneOf(Permission.class);
        };
    }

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
    private final Area area;
    private final String label;
    private final String description;

    Permission(Kind kind, String label, String description) { this(kind, null, label, description); }
    Permission(Kind kind, Area area, String label, String description) { this.kind = kind; this.area = area; this.label = label; this.description = description; }

    public Kind kind() { return kind; }
    /** For a change permission: its area; null for sections, fields and notifications. */
    public Area area() { return area; }
    public String label() { return label; }
    public String description() { return description; }
    public String authority() { return "PERM_" + name(); }

    /** Every section and field: what each built-in preset sees (they differ only in what they may change). */
    public static Set<Permission> seeEverything() {
        Set<Permission> out = EnumSet.noneOf(Permission.class);
        // net revenue and its per-person detail are only for the people they are ticked for, never part of a preset
        // nor are the "updated by" tags, the files on profiles or the Talent Pool, which are for the specific people they are ticked for
        for (Permission p : values()) if (p.kind != Kind.CHANGE && p != SEE_NET_REVENUE && p != SEE_NET_REVENUE_PEOPLE && p != SEE_UPDATE_TAGS && p != SEE_FILES && p != SEE_TALENT && p != SEE_TALENT_FAREWELL) out.add(p);
        return out;
    }
}
