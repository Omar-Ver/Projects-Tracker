package com.poms.service;

import com.poms.domain.*;
import com.poms.repository.PoAssignmentRepository;
import com.poms.repository.VacantPositionRepository;
import com.poms.security.Access;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * "Needs action" list: people and open vacancies still sitting on a PO that is closed, has passed its end date,
 * or ends within the next {@link #SOON_DAYS} days. Each person must be re-allocated or given a last working day.
 */
@Service
public class ActionService {

    public static final int SOON_DAYS = 30;

    /** reason: PO_CLOSED, PO_EXPIRED or PO_ENDING_SOON. kind: EMPLOYEE or VACANCY. */
    public record ActionItem(String kind, String reason, Long employeePk, String employeeId, String name, String employeeStatus,
                             LocalDate lastWorkingDay, Long vacancyId, Long poId, String poNumber, String poStatus,
                             LocalDate poEndDate, long daysLeft, String projectName, Long lineItemId, String lineNumber,
                             String lineDescription, LocalDate assignedSince, BigDecimal monthlyRate, String currency) {}

    /**
     * A PO line whose remaining budget can't carry the coming months at the current people's rates.
     * reason: LINE_CANT_COVER_NEXT_MONTH (red) or LINE_RUNNING_OUT (next month covered, the month after isn't).
     */
    public record LineAlert(String reason, Long poId, String poNumber, String projectName, String spocName, Long lineItemId,
                            String lineNumber, String description, String currency, BigDecimal lineRate, BigDecimal headcount,
                            BigDecimal budget, BigDecimal billedThroughThisMonth, BigDecimal leftAfterThisMonth,
                            String nextMonth, BigDecimal nextMonthNeed, BigDecimal shortfall, BigDecimal monthlyBilling,
                            double monthsCovered, List<String> people) {}

    /** Someone who has joined (hire date reached) but still has a system-made Employee ID. */
    public record NewIdItem(Long employeePk, String employeeId, String name, String role, LocalDate hireDate,
                            String projectName, String poNumber) {}

    /** Marked as resigned but the last working day isn't set yet. */
    public record MissingLwdItem(Long employeePk, String employeeId, String name, String role, String reason,
                                 String projectName, String poNumber) {}

    /** An open position opened before its PO arrived: needs a PO line before anyone can be hired and billed on it. */
    public record NoPoItem(Long vacancyId, String role, Long projectId, String projectName, LocalDate availableFrom,
                           LocalDate openedOn, long daysWaiting, BigDecimal monthlyRate, BigDecimal positionBudget, String notes,
                           /* filled before the PO arrived: who works there unbilled until the PO line is assigned */
                           String filledByEmployeeId, String filledByName, Long filledByPk, LocalDate filledAt) {}

    /** A vacant position someone filled: for information only, gone for a user once they have read it. */
    public record FilledItem(String key, Long vacancyId, String role, String projectName, String team, String poNumber,
                             String lineNumber, Long employeePk, String employeeId, String name, LocalDate startDate,
                             java.time.Instant filledOn) {}

    public static final String VACANCY_FILLED = "VACANCY_FILLED";
    /** Fills older than this are not announced any more, read or not. */
    static final int FILLED_DAYS = 30;

    /**
     * A change someone else made to a candidate or a project (from the audit log): for information only, gone for a
     * user once they have read it. details is empty for users who may not see salaries, budgets or contact details.
     */
    public record ChangeItem(String key, String kind, String entityType, Long entityId, String entityRef, String action,
                             String by, java.time.Instant at, String details,
                             /* a candidate's current name (entityRef is their Employee ID); null for projects */ String name) {}

    public static final String EMPLOYEE_CHANGE = "EMPLOYEE_CHANGE";
    public static final String PROJECT_CHANGE = "PROJECT_CHANGE";
    /** Kinds of notification that only inform and can be marked read. */
    static final Set<String> READABLE = Set.of(VACANCY_FILLED, EMPLOYEE_CHANGE, PROJECT_CHANGE, BlacklistService.DECISION_KIND);
    /** Changes older than this are not announced any more; at most this many of each kind are listed. */
    static final int CHANGE_DAYS = 14, CHANGE_MAX = 50;
    /** Blacklist news: shown only to people who blacklist or approve (see BlacklistService.seesReason). */
    static final Set<String> BLACKLIST_ACTIONS = Set.of("EMPLOYEE_BLACKLISTED", "EMPLOYEE_UNBLACKLISTED", "REHIRE_APPROVAL_REQUESTED",
            "REHIRE_APPROVED", "REHIRE_DECLINED", "REHIRE_APPROVAL_WITHDRAWN");

    public record ActionSummary(int closed, int expired, int endingSoon, List<ActionItem> items,
                                int linesShort, int linesLow, List<LineAlert> lines, List<NewIdItem> newIds,
                                List<NoPoItem> noPo, List<FilledItem> filled, List<ChangeItem> changes,
                                List<MissingLwdItem> missingLwd, List<DashboardService.OverLimitLine> overLimit,
                                /* re-hires of blacklisted people waiting for this user's approval; this user's requests decided (unread) */
                                List<BlacklistService.ApprovalDto> approvals, List<BlacklistService.ApprovalDto> decisions,
                                /* dashboard alerts a colleague gave to this user */ List<AssignedItem> assigned) {}

    /** A dashboard alert a colleague gave to the signed-in user; it stays until they mark it done. */
    public record AssignedItem(String key, String title, String detail, String link, String by, String note, java.time.Instant at) {}

    private final com.poms.repository.AuditRepository auditLog;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final ClockService clock;
    private final com.poms.repository.PurchaseOrderRepository orders;
    private final com.poms.repository.EmployeeRepository employees;
    private final CostSplitService costSplits;
    private final com.poms.repository.ReadNotificationRepository reads;
    private final org.springframework.beans.factory.ObjectProvider<DashboardService> dashboard;
    @org.springframework.beans.factory.annotation.Autowired
    private org.springframework.beans.factory.ObjectProvider<BlacklistService> blacklist;
    @org.springframework.beans.factory.annotation.Autowired private com.poms.repository.AlertAssignmentRepository given;
    @org.springframework.beans.factory.annotation.Autowired private com.poms.repository.AppUserRepository users;
    @org.springframework.beans.factory.annotation.Autowired private com.poms.security.ClientVisibility visibility;

    public ActionService(PoAssignmentRepository assignments, VacantPositionRepository vacancies, ClockService clock,
                         com.poms.repository.PurchaseOrderRepository orders, com.poms.repository.EmployeeRepository employees,
                         CostSplitService costSplits, com.poms.repository.ReadNotificationRepository reads,
                         com.poms.repository.AuditRepository auditLog, org.springframework.beans.factory.ObjectProvider<DashboardService> dashboard) {
        this.dashboard = dashboard;
        this.reads = reads; this.auditLog = auditLog;
        this.costSplits = costSplits;
        this.assignments = assignments; this.vacancies = vacancies; this.clock = clock; this.orders = orders; this.employees = employees;
    }

    /** People marked as resigned (Resigning) whose last working day still has to be set. */
    private List<MissingLwdItem> missingLwd() {
        java.util.Map<Long, PoAssignment> current = new java.util.HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails()) if (a.isActive()) current.putIfAbsent(a.getEmployee().getId(), a);
        return employees.findAll().stream()
                .filter(e -> e.getStatus() == EmployeeStatus.RESIGNING && e.getLastWorkingDay() == null)
                .sorted(Comparator.comparing(Employee::getFullName))
                .map(e -> {
                    PoAssignment a = current.get(e.getId());
                    return new MissingLwdItem(e.getId(), e.getEmployeeId(), e.getFullName(), e.getRole(), e.getResignationReason(),
                            a == null ? null : a.effectiveProject().getName(), a == null ? null : a.getLineItem().getPurchaseOrder().getPoNumber());
                }).toList();
    }

    /** Joined people (hire date reached, still working) whose Employee ID was made up by the system. */
    private List<NewIdItem> newIds(LocalDate today) {
        java.util.Map<Long, PoAssignment> current = new java.util.HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails()) if (a.isActive()) current.putIfAbsent(a.getEmployee().getId(), a);
        return employees.findAll().stream()
                .filter(e -> e.isSystemEmployeeId() && !e.isHireDatePending() && e.getStatus() != EmployeeStatus.RESIGNED && !e.getHireDate().isAfter(today))
                .sorted(Comparator.comparing(Employee::getHireDate).thenComparing(Employee::getFullName))
                .map(e -> {
                    PoAssignment a = current.get(e.getId());
                    return new NewIdItem(e.getId(), e.getEmployeeId(), e.getFullName(), e.getRole(), e.getHireDate(),
                            a == null ? null : a.effectiveProject().getName(), a == null ? null : a.getLineItem().getPurchaseOrder().getPoNumber());
                }).toList();
    }

    /**
     * Line budget check: budget left after this month (budget minus everything billed up to the end of this month)
     * against what the people on the line will be billed next month and the month after (same pro-rata rules as the
     * invoice, so leavers and PO ends are taken into account).
     */
    private List<LineAlert> lineAlerts(Long poId, LocalDate today) {
        java.time.YearMonth thisMonth = java.time.YearMonth.from(today), next = thisMonth.plusMonths(1), after = next.plusMonths(1);
        // what each line bills: its own people, less what cost splits move elsewhere, plus what they move here
        class Need { BigDecimal billed = BigDecimal.ZERO, next = BigDecimal.ZERO, after = BigDecimal.ZERO, monthly = BigDecimal.ZERO;
                     final java.util.LinkedHashSet<String> people = new java.util.LinkedHashSet<>(); }
        java.util.Map<Long, Need> byLine = new java.util.HashMap<>();
        CostSplitService.Plan plan = costSplits.plan();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            Employee e = a.getEmployee();
            PurchaseOrder own = a.getLineItem().getPurchaseOrder();
            LocalDate from = ProRata.billingStart(a.getStartDate(), own.getStartDate());
            LocalDate to = a.billableUntil();
            for (CostSplitService.Charge c : plan.charges(a, from, to)) {
                Need need = byLine.computeIfAbsent(c.line().getId(), k -> new Need());
                need.billed = need.billed.add(ProRata.amountBetween(c.rate(), c.from(), ProRata.minOpen(c.to(), thisMonth.atEndOfMonth())));
                BigDecimal n = ProRata.amountBetween(c.rate(), ProRata.max(c.from(), next.atDay(1)), ProRata.minOpen(c.to(), next.atEndOfMonth()));
                need.next = need.next.add(n);
                need.after = need.after.add(ProRata.amountBetween(c.rate(), ProRata.max(c.from(), after.atDay(1)), ProRata.minOpen(c.to(), after.atEndOfMonth())));
                if (a.isActive() && n.signum() > 0) need.people.add(e.getEmployeeId() + " " + e.getFullName());
            }
            if (a.isActive())
                for (CostSplitService.Charge c : plan.today(a, today)) {
                    Need need = byLine.computeIfAbsent(c.line().getId(), k -> new Need());
                    need.monthly = need.monthly.add(c.rate());
                }
        }
        List<LineAlert> out = new ArrayList<>();
        for (PurchaseOrder po : orders.findAllWithDetails()) {
            if (po.getStatus() != PoStatus.ACTIVE || (poId != null && !po.getId().equals(poId))) continue;
            for (PoLineItem li : po.getLineItems()) {
                Need need = byLine.getOrDefault(li.getId(), new Need());
                BigDecimal billed = need.billed, needNext = need.next, needAfter = need.after, monthly = need.monthly;
                List<String> people = new ArrayList<>(need.people);
                if (needNext.signum() == 0 && needAfter.signum() == 0) continue;   // nobody billed in the coming months
                BigDecimal left = li.getAllocatedAmount().subtract(billed);
                String reason;
                if (left.compareTo(needNext) < 0) reason = "LINE_CANT_COVER_NEXT_MONTH";
                else if (needAfter.signum() > 0 && left.subtract(needNext).compareTo(needAfter) < 0) reason = "LINE_RUNNING_OUT";
                else continue;
                BigDecimal shortfall = reason.equals("LINE_CANT_COVER_NEXT_MONTH") ? needNext.subtract(left) : needNext.add(needAfter).subtract(left);
                double covered = monthly.signum() == 0 ? 0 : Math.max(0, left.divide(monthly, 2, java.math.RoundingMode.HALF_UP).doubleValue());
                out.add(new LineAlert(reason, po.getId(), po.getPoNumber(), po.getProject().getName(), po.getSpocName(), li.getId(),
                        li.getLineNumber(), li.getDescription(), po.getCurrency(), li.getMonthlyRate(), li.getHeadcount(),
                        li.getAllocatedAmount(), billed.setScale(2, java.math.RoundingMode.HALF_UP), left.setScale(2, java.math.RoundingMode.HALF_UP),
                        next.toString(), needNext.setScale(2, java.math.RoundingMode.HALF_UP), shortfall.setScale(2, java.math.RoundingMode.HALF_UP),
                        monthly, covered, people));
            }
        }
        out.sort(Comparator.comparing((LineAlert l) -> l.reason().equals("LINE_CANT_COVER_NEXT_MONTH") ? 0 : 1)
                .thenComparing(LineAlert::shortfall, Comparator.reverseOrder()));
        return out;
    }

    @Transactional(readOnly = true)
    public ActionSummary list(Long poId) { return list(poId, false); }

    /** Everything that needs action, whichever notifications the user has ticked: the dashboard picks what they may see. */
    @Transactional(readOnly = true)
    ActionSummary everything() { return list(null, true); }

    private ActionSummary list(Long poId, boolean all) {
        LocalDate today = clock.today();
        List<ActionItem> items = new ArrayList<>();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            if (!a.isActive()) continue;
            Employee e = a.getEmployee();
            if (e.getStatus() == EmployeeStatus.RESIGNED) continue;
            PurchaseOrder po = a.getLineItem().getPurchaseOrder();
            if (poId != null && !po.getId().equals(poId)) continue;
            String reason = reason(po, today);
            if (reason == null) continue;
            // Already handled: leaving on or before the PO ends (for an open PO).
            if (po.getStatus() == PoStatus.ACTIVE && e.getLastWorkingDay() != null && !e.getLastWorkingDay().isAfter(po.getEndDate())) continue;
            // confirmed to go on after the PO end: asked again when its money runs out
            if (po.getStatus() == PoStatus.ACTIVE && a.getPastEndUntil() != null && po.getEndDate().isBefore(today) && !PoEndService.needsDecision(a, today)) continue;
            PoLineItem li = a.getLineItem();
            items.add(new ActionItem("EMPLOYEE", reason, e.getId(), e.getEmployeeId(), e.getFullName(), e.getStatus().name(),
                    e.getLastWorkingDay(), null, po.getId(), po.getPoNumber(), po.getStatus().name(), po.getEndDate(),
                    ChronoUnit.DAYS.between(today, po.getEndDate()), a.effectiveProject().getName(), li.getId(), li.getLineNumber(),
                    li.getDescription(), a.getStartDate(), a.getMonthlyRate(), po.getCurrency()));
        }
        for (VacantPosition v : vacancies.findAllWithDetails()) {
            if (!v.getStatus().isLive() || !v.hasPo()) continue; // PO missing: listed in noPo
            PurchaseOrder po = v.getLineItem().getPurchaseOrder();
            if (poId != null && !po.getId().equals(poId)) continue;
            String reason = reason(po, today);
            if (reason == null || reason.equals("PO_ENDING_SOON")) continue; // a vacancy only needs action once the PO is over
            PoLineItem li = v.getLineItem();
            items.add(new ActionItem("VACANCY", reason, null, null, v.getRole(), v.getStatus().name(), null, v.getId(), po.getId(), po.getPoNumber(),
                    po.getStatus().name(), po.getEndDate(), ChronoUnit.DAYS.between(today, po.getEndDate()),
                    v.effectiveProject().getName(), li.getId(), li.getLineNumber(), li.getDescription(), null,
                    v.getMonthlyRate(), po.getCurrency()));
        }
        items.sort(Comparator.comparing((ActionItem i) -> order(i.reason())).thenComparing(ActionItem::poNumber)
                .thenComparing(i -> i.name() == null ? "" : i.name()));
        // The bell (no PO given) holds only the notifications this user gets; one PO's own panel shows everything on it.
        boolean bell = poId == null;
        if (bell && !all && !Access.notified(Permission.NOTIFY_PO_ENDING)) items = List.of();
        List<LineAlert> lines = bell && !all && !Access.notified(Permission.NOTIFY_PO_LINES) ? List.of() : lineAlerts(poId, today);
        return new ActionSummary(
                (int) items.stream().filter(i -> i.reason().equals("PO_CLOSED")).count(),
                (int) items.stream().filter(i -> i.reason().equals("PO_EXPIRED")).count(),
                (int) items.stream().filter(i -> i.reason().equals("PO_ENDING_SOON")).count(), items,
                (int) lines.stream().filter(l -> l.reason().equals("LINE_CANT_COVER_NEXT_MONTH")).count(),
                (int) lines.stream().filter(l -> l.reason().equals("LINE_RUNNING_OUT")).count(), lines,
                bell && (all || Access.notified(Permission.NOTIFY_TEMP_IDS)) ? newIds(today) : List.of(),
                bell && (all || Access.notified(Permission.NOTIFY_NO_PO)) ? noPo(today) : List.of(),
                bell && !all && Access.notified(Permission.NOTIFY_VACANCY_FILLED) ? filled(currentUser()) : List.of(),
                bell && !all ? changes(currentUser()) : List.of(),
                bell && (all || Access.notified(Permission.NOTIFY_MISSING_LWD)) ? missingLwd() : List.of(),
                // lines billed past their budget: the bell for those ticked to be told, the PO's own panel for everyone
                !bell || all || Access.notified(Permission.NOTIFY_LINE_OVER_LIMIT) ? dashboard.getObject().overLimitLines(poId) : List.of(),
                bell && !all ? blacklist.getObject().pendingList() : List.of(),
                bell && !all ? decisions(currentUser()) : List.of(),
                bell && !all ? assigned(currentUser()) : List.of());
    }

    /**
     * Changes other people made to candidates and projects in the last CHANGE_DAYS days that this user has not read,
     * for the kinds they get. The automatic daily job ("system") and their own changes are left out.
     */
    private List<ChangeItem> changes(String username) {
        boolean employees = Access.notified(Permission.NOTIFY_EMPLOYEE_CHANGES), projects = Access.notified(Permission.NOTIFY_PROJECT_CHANGES);
        if (username == null || (!employees && !projects)) return List.of();
        List<String> types = new ArrayList<>();
        if (employees) types.add("Employee");
        if (projects) types.add("Project");
        Set<String> read = new HashSet<>();
        reads.findByUsernameAndKind(username, EMPLOYEE_CHANGE).forEach(r -> read.add(EMPLOYEE_CHANGE + r.getRefKey()));
        reads.findByUsernameAndKind(username, PROJECT_CHANGE).forEach(r -> read.add(PROJECT_CHANGE + r.getRefKey()));
        // figures and contact details in the change text only for those who may see them
        boolean details = Access.seesSalary() && Access.seesBudget() && Access.seesContacts();
        boolean blacklistNews = BlacklistService.seesReason();
        Map<String, Integer> count = new HashMap<>();
        List<ChangeItem> out = new ArrayList<>();
        for (AuditEntry a : auditLog.findTop300ByEntityTypeInAndOccurredAtAfterOrderByOccurredAtDescIdDesc(types,
                java.time.Instant.now().minus(CHANGE_DAYS, ChronoUnit.DAYS))) {
            if (a.getUsername() == null || a.getUsername().equals("system") || a.getUsername().equalsIgnoreCase(username)) continue;
            // the blacklist (and requests to re-hire blacklisted people) only for those who deal with it
            if (BLACKLIST_ACTIONS.contains(a.getAction()) && !blacklistNews) continue;
            String kind = "Employee".equals(a.getEntityType()) ? EMPLOYEE_CHANGE : PROJECT_CHANGE;
            String key = String.valueOf(a.getId());
            if (read.contains(kind + key) || count.merge(kind, 1, Integer::sum) > CHANGE_MAX) continue;
            out.add(new ChangeItem(key, kind, a.getEntityType(), a.getEntityId(), a.getEntityRef(), a.getAction(),
                    a.getUsername(), a.getOccurredAt(), details ? a.getDetails() : null, null));
        }
        // candidates' names (the log keeps their Employee ID)
        Set<Long> ids = new HashSet<>();
        for (ChangeItem c : out) if (EMPLOYEE_CHANGE.equals(c.kind()) && c.entityId() != null) ids.add(c.entityId());
        if (ids.isEmpty()) return out;
        Map<Long, String> names = new HashMap<>();
        this.employees.findAllById(ids).forEach(e -> names.put(e.getId(), e.getFullName()));
        return out.stream().map(c -> c.entityId() != null && names.containsKey(c.entityId()) && EMPLOYEE_CHANGE.equals(c.kind())
                ? new ChangeItem(c.key(), c.kind(), c.entityType(), c.entityId(), c.entityRef(), c.action(), c.by(), c.at(), c.details(), names.get(c.entityId()))
                : c).toList();
    }

    /** Dashboard alerts given to this user, without any that name something they can no longer see. */
    private List<AssignedItem> assigned(String username) {
        if (username == null) return List.of();
        return given.findByAssignedToOrderByAssignedAtDesc(username).stream()
                .filter(a -> visibility.seesText(a.getTitle() + " " + nz(a.getDetail()) + " " + nz(a.getNote())))
                .map(a -> new AssignedItem(a.getAlertKey(), a.getTitle(), a.getDetail(), a.getLink(),
                        users.findByUsername(a.getAssignedBy()).map(AppUser::getFullName).orElse(a.getAssignedBy()), a.getNote(), a.getAssignedAt())).toList();
    }
    private static String nz(String s) { return s == null ? "" : s; }

    /** The signed-in user's re-hire requests (blacklisted people) that were approved or declined and not read yet. */
    private List<BlacklistService.ApprovalDto> decisions(String username) {
        if (username == null) return List.of();
        Set<String> read = new HashSet<>();
        reads.findByUsernameAndKind(username, BlacklistService.DECISION_KIND).forEach(r -> read.add(r.getRefKey()));
        return blacklist.getObject().decisionsFor(username, read);
    }

    /** The signed-in user has read these notifications (kinds that only inform): not shown to them again. */
    @Transactional
    public void markRead(String kind, List<String> keys) {
        String username = currentUser();
        if (username == null || keys == null || kind == null || !READABLE.contains(kind)) return;
        for (String key : new LinkedHashSet<>(keys)) {
            if (key == null || key.isBlank() || key.length() > 80) continue;
            if (!reads.existsByUsernameAndKindAndRefKey(username, kind, key))
                reads.save(new com.poms.domain.ReadNotification(username, kind, key));
        }
    }

    /** Positions filled in the last FILLED_DAYS days that this user has not read yet, newest first. */
    private List<FilledItem> filled(String username) {
        java.time.Instant since = java.time.Instant.now().minus(FILLED_DAYS, ChronoUnit.DAYS);
        Set<String> read = new HashSet<>();
        if (username != null) reads.findByUsernameAndKind(username, VACANCY_FILLED).forEach(r -> read.add(r.getRefKey()));
        List<FilledItem> out = new ArrayList<>();
        for (VacantPosition v : vacancies.findAllWithDetails()) {
            if (v.getStatus() != VacancyStatus.FILLED || v.getFilledBy() == null || v.getFilledRecordedAt() == null
                    || v.getFilledRecordedAt().isBefore(since)) continue;
            Employee e = v.getFilledBy();
            String key = v.getId() + ":" + e.getId();
            if (read.contains(key)) continue;
            Project p = v.effectiveProject();
            PoLineItem li = v.getLineItem();
            out.add(new FilledItem(key, v.getId(), v.getRole(), p == null ? null : p.getName(), v.getTeam(),
                    li == null ? null : li.getPurchaseOrder().getPoNumber(), li == null ? null : li.getLineNumber(),
                    e.getId(), e.getEmployeeId(), e.getFullName(), v.getFilledAt(), v.getFilledRecordedAt()));
        }
        out.sort(Comparator.comparing(FilledItem::filledOn).reversed());
        return out;
    }

    /** The signed-in user marks these "position filled" notifications as read: they are not shown to them again. */
    @Transactional
    public void markFilledRead(List<String> keys) { markRead(VACANCY_FILLED, keys); }

    private static String currentUser() {
        var a = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        return a == null || !a.isAuthenticated() ? null : a.getName();
    }

    /** Open positions still waiting for a PO, longest waiting first. */
    private List<NoPoItem> noPo(LocalDate today) {
        List<NoPoItem> out = new ArrayList<>();
        Set<Long> onPo = new HashSet<>();
        for (PoAssignment a : assignments.findAllWithDetails()) if (a.isActive()) onPo.add(a.getEmployee().getId());
        for (VacantPosition v : vacancies.findAllWithDetails()) {
            if (v.hasPo()) continue;
            // live, or filled before the PO arrived while the person still has no PO line
            Employee by = v.getStatus() == VacancyStatus.FILLED ? v.getFilledBy() : null;
            if (!v.getStatus().isLive() && (by == null || onPo.contains(by.getId()))) continue;
            Project p = v.effectiveProject();
            LocalDate opened = v.getCreatedAt().atZone(java.time.ZoneId.systemDefault()).toLocalDate();
            out.add(new NoPoItem(v.getId(), v.getRole(), p == null ? null : p.getId(), p == null ? null : p.getName(),
                    v.getAvailableFrom(), opened, Math.max(0, ChronoUnit.DAYS.between(opened, today)), v.getMonthlyRate(),
                    Access.seesBudget() ? v.getPositionBudget() : null, v.getNotes(),
                    by == null ? null : by.getEmployeeId(), by == null ? null : by.getFullName(), by == null ? null : by.getId(),
                    by == null ? null : ProRata.max(v.getFilledAt(), by.getHireDate())));
        }
        out.sort(Comparator.comparing(NoPoItem::openedOn).thenComparing(NoPoItem::vacancyId));
        return out;
    }

    private static String reason(PurchaseOrder po, LocalDate today) {
        if (po.getStatus() == PoStatus.CLOSED) return "PO_CLOSED";
        if (po.getEndDate().isBefore(today)) return "PO_EXPIRED";
        if (!po.getEndDate().isAfter(today.plusDays(SOON_DAYS))) return "PO_ENDING_SOON";
        return null;
    }

    private static int order(String reason) {
        return switch (reason) { case "PO_CLOSED" -> 0; case "PO_EXPIRED" -> 1; default -> 2; };
    }
}
