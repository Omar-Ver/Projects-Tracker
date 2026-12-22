package com.poms.security;

import com.poms.domain.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;

import java.time.LocalDate;
import java.util.*;
import java.util.function.Supplier;

/**
 * Which clients the signed-in user may see, and so which records. A restricted client is seen only by the users and roles chosen for it and
 * by administrators; everything under it (projects, POs, people, positions, invoices, history...) is hidden from everyone else.
 * This is on top of permissions: being chosen for a client shows its data, but salaries, prices etc. still need their own permission.
 *
 * <p>{@link ClientVisibilityConfig} applies it to everything the repositories return, so no screen, export or notification has to
 * remember it. Code whose result must be right whoever asks (the daily job, "already invoiced?", duplicates) uses {@link #unrestricted}.
 *
 * <p>A person belongs to the client they work for now, else the last one. People with no client at all are visible to everyone.
 */
@Component
public class ClientVisibility {

    private static final String KEY = ClientVisibility.class.getName();
    private static final ThreadLocal<Integer> OFF = ThreadLocal.withInitial(() -> 0);

    /** Everything the user may not see; ids that aren't here (e.g. just created) are visible. */
    static final class Hidden {
        final Set<Long> clients = new HashSet<>(), projects = new HashSet<>(), orders = new HashSet<>(), lines = new HashSet<>(),
                assignments = new HashSet<>(), employees = new HashSet<>(), vacancies = new HashSet<>(), invoices = new HashSet<>();
        /** Existing records, to tell a deleted one in the audit log (whose client is no longer known). */
        final Map<String, Set<Long>> existing = new HashMap<>();
        final Set<String> spocs = new HashSet<>(), words = new HashSet<>();
        boolean none() { return clients.isEmpty(); }
    }
    private static final Hidden NOTHING = new Hidden();

    private final JdbcTemplate jdbc;

    public ClientVisibility(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    /** Runs something on all the data. The caller must not hand hidden records to the user. */
    public static <T> T unrestricted(Supplier<T> work) {
        OFF.set(OFF.get() + 1);
        try { return work.get(); } finally {
            int n = OFF.get() - 1;
            if (n == 0) OFF.remove(); else OFF.set(n);
        }
    }

    /** Nothing is hidden from the signed-in user (figures for the whole company are really the whole company). */
    public boolean seesEverything() { return hidden().none(); }
    /** Whether another (non-administrator) user may see these records; null ids are ignored. */
    public boolean userSees(String username, Long poId, Long employeeId, Long vacancyId) {
        Hidden h = compute(username);
        return !h.orders.contains(poId) && !h.employees.contains(employeeId) && !h.vacancies.contains(vacancyId);
    }
    public boolean seesClient(Long id) { return !hidden().clients.contains(id); }
    public boolean seesAssignment(Long id) { return !hidden().assignments.contains(id); }
    /** Whether a text (e.g. a filter someone shared) names nothing the user can't see. */
    public boolean seesText(String s) { return hidden().words.stream().noneMatch(lower(s)::contains); }
    public boolean seesEmployee(Long id) { return !hidden().employees.contains(id); }

    /** Lines of text without the ones that name something the user can't see. */
    public List<String> withoutHidden(List<String> lines) {
        Hidden h = hidden();
        return h.none() ? lines : lines.stream().filter(l -> h.words.stream().noneMatch(lower(l)::contains)).toList();
    }

    /** Whether a person has PO work at a client the user can't see (their full record can't be merged or deleted by them). */
    public boolean hasHiddenHistory(Long employeeId) {
        Hidden h = hidden();
        if (h.none()) return false;
        return jdbc.queryForList("SELECT id FROM po_assignments WHERE employee_id = ?", Long.class, employeeId).stream().anyMatch(h.assignments::contains)
                || jdbc.queryForList("SELECT id FROM vacant_positions WHERE filled_by_employee_id = ? OR vacated_by_employee_id = ?", Long.class, employeeId, employeeId)
                    .stream().anyMatch(h.vacancies::contains);
    }

    /** kind: the word in the address (/api/{kind}/{id}). */
    boolean seesPath(String kind, Long id) {
        Hidden h = hidden();
        return switch (kind) {
            case "clients" -> !h.clients.contains(id);
            case "projects" -> !h.projects.contains(id);
            case "purchase-orders" -> !h.orders.contains(id);
            case "po-lines" -> !h.lines.contains(id);
            case "employees" -> !h.employees.contains(id);
            case "vacancies" -> !h.vacancies.contains(id);
            case "invoices" -> !h.invoices.contains(id);
            default -> true;
        };
    }

    static boolean guarded(Object o) {
        return o instanceof Client || o instanceof Project || o instanceof PurchaseOrder || o instanceof PoLineItem || o instanceof PoAssignment
                || o instanceof VacantPosition || o instanceof Employee || o instanceof Invoice || o instanceof EmployeeReward || o instanceof PoLineCharge
                || o instanceof CostSplit || o instanceof SalaryChange || o instanceof EmploymentPeriod || o instanceof EmployeeNote
                || o instanceof EmployeeAttachment || o instanceof RehireApproval || o instanceof SpocProfile || o instanceof AuditEntry;
    }

    /** Only ids are read, so nothing is loaded for the check. */
    boolean sees(Object o) {
        // the Talent Pool's history is part of that section
        if (o instanceof AuditEntry a && "Talent".equals(a.getEntityType()) && OFF.get() == 0 && !Access.can(Permission.SEE_TALENT)) return false;
        Hidden h = hidden();
        if (h.none()) return true;
        if (o instanceof Client c) return !h.clients.contains(c.getId());
        if (o instanceof Project p) return !h.projects.contains(p.getId());
        if (o instanceof PurchaseOrder po) return !h.orders.contains(po.getId());
        if (o instanceof PoLineItem li) return !h.lines.contains(li.getId());
        if (o instanceof PoAssignment a) return !h.assignments.contains(a.getId());
        if (o instanceof VacantPosition v) return !h.vacancies.contains(v.getId());
        if (o instanceof Employee e) return !h.employees.contains(e.getId());
        if (o instanceof Invoice i) return !h.invoices.contains(i.getId());
        // what was paid or billed on a PO goes with the PO, not with where the person works now
        if (o instanceof EmployeeReward r) return !h.lines.contains(r.getLineItem().getId());
        if (o instanceof PoLineCharge c) return !h.lines.contains(c.getLineItem().getId());
        if (o instanceof CostSplit s) return !h.assignments.contains(s.getAssignment().getId());
        if (o instanceof SalaryChange s) return !h.employees.contains(s.getEmployee().getId());
        if (o instanceof EmploymentPeriod p) return !h.employees.contains(p.getEmployee().getId());
        if (o instanceof EmployeeNote n) return !h.employees.contains(n.getEmployee().getId());
        if (o instanceof EmployeeAttachment a) return !h.employees.contains(a.getEmployee().getId());
        if (o instanceof RehireApproval a) return !h.employees.contains(a.getEmployee().getId());
        if (o instanceof SpocProfile s) return !h.spocs.contains(lower(s.getName()));
        if (o instanceof AuditEntry a) return seesAudit(h, a);
        return true;
    }

    /** An entry about a hidden record, about one that no longer exists, or whose text names something hidden, isn't shown. */
    private boolean seesAudit(Hidden h, AuditEntry a) {
        String type = a.getEntityType() == null ? "" : a.getEntityType();
        Long id = a.getEntityId();
        Set<Long> hidden = switch (type) {
            case "Client" -> h.clients;
            case "Project" -> h.projects;
            case "PurchaseOrder" -> h.orders;
            case "Employee" -> h.employees;
            case "Invoice" -> h.invoices;
            default -> null;
        };
        if (hidden != null && id != null) {
            if (hidden.contains(id)) return false;
            Set<Long> there = h.existing.computeIfAbsent(type, t -> new HashSet<>(jdbc.queryForList("SELECT id FROM " + switch (t) {
                case "Client" -> "clients"; case "Project" -> "projects"; case "PurchaseOrder" -> "purchase_orders"; case "Employee" -> "employees"; default -> "invoices";
            }, Long.class)));
            if (!there.contains(id)) return false;
        }
        if ("SpocProfile".equals(type) && h.spocs.contains(lower(a.getEntityRef()))) return false;
        String text = lower((a.getEntityRef() == null ? "" : a.getEntityRef()) + " " + (a.getDetails() == null ? "" : a.getDetails()));
        return h.words.stream().noneMatch(text::contains);
    }

    /** Worked out once per request; nothing to do for administrators and while no client is restricted. */
    private Hidden hidden() {
        if (OFF.get() > 0) return NOTHING;
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        if (a == null || !a.isAuthenticated() || a instanceof AnonymousAuthenticationToken || Access.can(Permission.ADMIN)) return NOTHING;
        RequestAttributes req = RequestContextHolder.getRequestAttributes();
        String key = KEY + ":" + a.getName();
        if (req != null && req.getAttribute(key, RequestAttributes.SCOPE_REQUEST) instanceof Hidden h) return h;
        Hidden h = compute(a.getName());
        if (req != null) req.setAttribute(key, h, RequestAttributes.SCOPE_REQUEST);
        return h;
    }

    /** Plain SQL, so it neither goes through the filtered repositories nor flushes the caller's unsaved changes. */
    private Hidden compute(String username) {
        Hidden h = new Hidden();
        h.clients.addAll(jdbc.queryForList("SELECT c.id FROM clients c WHERE c.restricted = TRUE AND NOT EXISTS (SELECT 1 FROM client_viewers v "
                + "JOIN app_users u ON u.id = v.user_id WHERE v.client_id = c.id AND u.username = ?) AND NOT EXISTS (SELECT 1 FROM client_viewer_roles r "
                + "JOIN app_users u ON u.role_id = r.role_id WHERE r.client_id = c.id AND u.username = ?)", Long.class, username, username));
        if (h.none()) return h;
        Set<String> seenSpocs = new HashSet<>();
        jdbc.query("SELECT id, name FROM clients", rs -> { if (h.clients.contains(rs.getLong(1))) word(h, rs.getString(2)); });
        jdbc.query("SELECT id, client_id, name, spoc_name FROM projects", rs -> {
            boolean hide = h.clients.contains((Long) rs.getObject(2, Long.class));
            if (hide) { h.projects.add(rs.getLong(1)); word(h, rs.getString(3)); }
            if (rs.getString(4) != null) (hide ? h.spocs : seenSpocs).add(lower(rs.getString(4)));
        });
        Set<String> visiblePos = new HashSet<>();
        jdbc.query("SELECT id, project_id, po_number, spoc_name FROM purchase_orders", rs -> {
            boolean hide = h.projects.contains(rs.getLong(2));
            if (hide) { h.orders.add(rs.getLong(1)); word(h, rs.getString(3)); } else visiblePos.add(lower(rs.getString(3)));
            if (rs.getString(4) != null) (hide ? h.spocs : seenSpocs).add(lower(rs.getString(4)));
        });
        h.spocs.removeAll(seenSpocs);
        jdbc.query("SELECT id, purchase_order_id FROM po_line_items", rs -> { if (h.orders.contains(rs.getLong(2))) h.lines.add(rs.getLong(1)); });

        // where each person is: their active allocation, else the last one, else the position they hold or left
        record Place(int rank, LocalDate since, long id, boolean hide) {}
        Map<Long, Place> places = new HashMap<>();
        Comparator<Place> best = Comparator.comparingInt(Place::rank).thenComparing(Place::since).thenComparingLong(Place::id);
        jdbc.query("SELECT id, employee_id, line_item_id, project_id, active, start_date FROM po_assignments", rs -> {
            boolean hide = h.lines.contains(rs.getLong(3)) || h.projects.contains(rs.getObject(4, Long.class));
            if (hide) h.assignments.add(rs.getLong(1));
            places.merge(rs.getLong(2), new Place(rs.getBoolean(5) ? 5 : 3, rs.getObject(6, LocalDate.class), rs.getLong(1), hide), (x, y) -> best.compare(x, y) >= 0 ? x : y);
        });
        Set<Long> pending = new HashSet<>(), here = new HashSet<>();
        jdbc.query("SELECT id, hire_date_pending FROM employees WHERE status <> 'RESIGNED'", rs -> { here.add(rs.getLong(1)); if (rs.getBoolean(2)) pending.add(rs.getLong(1)); });
        jdbc.query("SELECT id, line_item_id, project_id, filled_by_employee_id, vacated_by_employee_id FROM vacant_positions", rs -> {
            long id = rs.getLong(1);
            boolean hide = h.lines.contains(rs.getObject(2, Long.class)) || h.projects.contains(rs.getObject(3, Long.class));
            if (hide) h.vacancies.add(id);
            Long filledBy = rs.getObject(4, Long.class), vacatedBy = rs.getObject(5, Long.class);
            // hired into a position but not on a PO line yet: that position says where they are, not an earlier allocation
            boolean now = pending.contains(filledBy) || (rs.getObject(2, Long.class) == null && here.contains(filledBy));
            if (filledBy != null) places.merge(filledBy, new Place(now ? 4 : 2, LocalDate.MIN, id, hide), (x, y) -> best.compare(x, y) >= 0 ? x : y);
            if (vacatedBy != null) places.merge(vacatedBy, new Place(1, LocalDate.MIN, id, hide), (x, y) -> best.compare(x, y) >= 0 ? x : y);
        });
        jdbc.query("SELECT id, placement_client_id, employee_id, full_name FROM employees", rs -> {
            Place p = places.get(rs.getLong(1));
            if (p == null ? !h.clients.contains(rs.getObject(2, Long.class)) : !p.hide()) return;
            h.employees.add(rs.getLong(1));
            word(h, rs.getString(3)); word(h, rs.getString(4));
        });
        // an invoice is hidden when any of it is for a hidden client, or for a PO that can't be found any more
        jdbc.query("SELECT id, project_id FROM invoices", rs -> { if (h.projects.contains(rs.getObject(2, Long.class))) h.invoices.add(rs.getLong(1)); });
        jdbc.query("SELECT DISTINCT invoice_id, po_number FROM invoice_lines", rs -> { if (!visiblePos.contains(lower(rs.getString(2)))) h.invoices.add(rs.getLong(1)); });
        return h;
    }

    private static void word(Hidden h, String s) { if (s != null && s.trim().length() >= 4) h.words.add(lower(s)); }
    private static String lower(String s) { return s == null ? "" : s.trim().toLowerCase(Locale.ROOT); }
}
