package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.security.Access;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;

/**
 * "What happened between two days" (the dashboard's period: a quarter or any from-to): who joined, dropped the
 * offer, resigned or left, who was still waiting to join at its end, headcount at both ends, POs that started or
 * ended, positions opened, filled or cancelled, what was invoiced and, for those with the Audit Log, how much of
 * each kind of change was made. It reads the records as they are; the system date is not moved.
 * Each part follows the sections the user may open; project names narrow it like the dashboard filter.
 */
@Service
public class PeriodReviewService {

    public record Person(Long id, String employeeId, String name, LocalDate date, String project) {}
    public record Po(Long id, String poNumber, String project, LocalDate startDate, LocalDate endDate) {}
    public record Position(Long id, String role, String project, LocalDate date, String who) {}
    public record Amount(String currency, BigDecimal amount, int invoices) {}
    public record Activity(String action, long count) {}
    public record PeriodReview(LocalDate from, LocalDate to,
                               Integer headcountStart, Integer headcountEnd,
                               List<Person> joined, List<Person> dropped, List<Person> resigned, List<Person> left, List<Person> waitingAtEnd,
                               List<Po> posStarted, List<Po> posEnded,
                               List<Position> positionsOpened, List<Position> positionsFilled, List<Position> positionsCancelled,
                               List<Amount> invoiced, List<Activity> activity) {}

    private final EmployeeRepository employees;
    private final PoAssignmentRepository assignments;
    private final PurchaseOrderRepository orders;
    private final VacantPositionRepository vacancies;
    private final InvoiceRepository invoices;
    private final ProjectRepository projects;
    private final AuditRepository audit;

    public PeriodReviewService(EmployeeRepository employees, PoAssignmentRepository assignments, PurchaseOrderRepository orders,
                               VacantPositionRepository vacancies, InvoiceRepository invoices, ProjectRepository projects, AuditRepository audit) {
        this.employees = employees; this.assignments = assignments; this.orders = orders; this.vacancies = vacancies;
        this.invoices = invoices; this.projects = projects; this.audit = audit;
    }

    @Transactional(readOnly = true)
    public PeriodReview review(LocalDate from, LocalDate to, Collection<String> projectNames) {
        if (!Access.can(Permission.SEE_DASHBOARD))
            throw new ApiException(HttpStatus.FORBIDDEN, "The period review is part of the Dashboard.", null);
        if (from == null || to == null) throw ApiException.rule("Choose the period.", Map.of("from", "Pick the first and last day."));
        if (to.isBefore(from)) throw ApiException.rule("The period ends before it starts.", Map.of("to", "Pick a last day on or after " + from + "."));
        if (java.time.temporal.ChronoUnit.DAYS.between(from, to) > 3700) throw ApiException.rule("Choose at most ten years.", Map.of("from", "The period is too long."));
        Set<String> wanted = projectNames == null ? Set.of() : projectNames.stream().filter(s -> s != null && !s.isBlank())
                .map(s -> s.trim().toLowerCase(Locale.ROOT)).collect(Collectors.toSet());
        java.util.function.Predicate<String> inProject = name -> wanted.isEmpty() || (name != null && wanted.contains(name.toLowerCase(Locale.ROOT)));

        // ---- people
        Integer hcStart = null, hcEnd = null;
        List<Person> joined = null, dropped = null, resigned = null, left = null, waiting = null;
        if (Access.can(Permission.SEE_EMPLOYEES)) {
            joined = new ArrayList<>(); dropped = new ArrayList<>(); resigned = new ArrayList<>(); left = new ArrayList<>(); waiting = new ArrayList<>();
            // the project each person was on: their latest allocation (or the position they filled before its PO came)
            Map<Long, String> projectOf = new HashMap<>();
            Map<Long, LocalDate> since = new HashMap<>();
            for (PoAssignment a : assignments.findAllWithDetails()) {
                Long id = a.getEmployee().getId();
                if (!since.containsKey(id) || a.getStartDate().isAfter(since.get(id))) { since.put(id, a.getStartDate()); projectOf.put(id, a.effectiveProject().getName()); }
            }
            for (VacantPosition v : vacancies.findAllWithDetails())
                if (v.getFilledBy() != null && v.effectiveProject() != null) projectOf.putIfAbsent(v.getFilledBy().getId(), v.effectiveProject().getName());
            ZoneId zone = ZoneId.systemDefault();
            int start = 0, end = 0;
            for (Employee e : employees.findAll()) {
                String project = projectOf.get(e.getId());
                if (!inProject.test(project)) continue;
                boolean isDropped = e.isDropped();
                LocalDate droppedOn = isDropped ? e.getResignedOn() : null;
                LocalDate hire = e.isHireDatePending() ? null : e.getHireDate();
                LocalDate added = e.getCreatedAt() == null ? null : e.getCreatedAt().atZone(zone).toLocalDate();
                if (!isDropped && working(e, hire, from)) start++;
                if (!isDropped && working(e, hire, to)) end++;
                if (!isDropped && in(hire, from, to)) joined.add(person(e, hire, project));
                if (isDropped && in(droppedOn, from, to)) dropped.add(person(e, droppedOn, project));
                if (!isDropped && in(e.getResignationRecordedOn(), from, to)) resigned.add(person(e, e.getResignationRecordedOn(), project));
                if (!isDropped && in(e.getLastWorkingDay(), from, to)) left.add(person(e, e.getLastWorkingDay(), project));
                boolean droppedByEnd = isDropped && (droppedOn == null || !droppedOn.isAfter(to));
                if (!droppedByEnd && (added == null || !added.isAfter(to)) && (hire == null ? e.isHireDatePending() : hire.isAfter(to)))
                    waiting.add(person(e, hire, project));
            }
            hcStart = start; hcEnd = end;
            for (List<Person> l : List.of(joined, dropped, resigned, left, waiting))
                l.sort(Comparator.comparing(Person::date, Comparator.nullsLast(Comparator.naturalOrder())).thenComparing(Person::name, String.CASE_INSENSITIVE_ORDER));
        }

        // ---- POs and positions
        List<Po> started = null, ended = null;
        if (Access.can(Permission.SEE_POS) || Access.can(Permission.SEE_PROJECTS)) {
            started = new ArrayList<>(); ended = new ArrayList<>();
            for (PurchaseOrder po : orders.findAll()) {
                String project = po.getProject() == null ? null : po.getProject().getName();
                if (!inProject.test(project)) continue;
                Po p = new Po(po.getId(), po.getPoNumber(), project, po.getStartDate(), po.getEndDate());
                if (in(po.getStartDate(), from, to)) started.add(p);
                if (in(po.getEndDate(), from, to)) ended.add(p);
            }
            started.sort(Comparator.comparing(Po::startDate));
            ended.sort(Comparator.comparing(Po::endDate));
        }
        List<Position> opened = null, filled = null, cancelled = null;
        if (Access.can(Permission.SEE_EMPLOYEES) || Access.can(Permission.SEE_POS)) {
            opened = new ArrayList<>(); filled = new ArrayList<>(); cancelled = new ArrayList<>();
            ZoneId zone = ZoneId.systemDefault();
            for (VacantPosition v : vacancies.findAllWithDetails()) {
                String project = v.effectiveProject() == null ? null : v.effectiveProject().getName();
                if (!inProject.test(project)) continue;
                LocalDate created = v.getCreatedAt() == null ? null : v.getCreatedAt().atZone(zone).toLocalDate();
                LocalDate cancelledOn = v.getCancelledAt() == null ? null : v.getCancelledAt().atZone(zone).toLocalDate();
                if (in(created, from, to)) opened.add(new Position(v.getId(), v.getRole(), project, created, null));
                if (v.getFilledBy() != null && in(v.getFilledAt(), from, to)) filled.add(new Position(v.getId(), v.getRole(), project, v.getFilledAt(), v.getFilledBy().getFullName()));
                if (in(cancelledOn, from, to)) cancelled.add(new Position(v.getId(), v.getRole(), project, cancelledOn, null));
            }
            for (List<Position> l : List.of(opened, filled, cancelled)) l.sort(Comparator.comparing(Position::date));
        }

        // ---- invoiced: invoices whose billing month falls in the period, by currency
        List<Amount> invoiced = null;
        if (Access.can(Permission.SEE_INVOICES)) {
            Map<Long, String> projectName = projects.findAll().stream().collect(Collectors.toMap(Project::getId, Project::getName));
            YearMonth first = YearMonth.from(from), last = YearMonth.from(to);
            Map<String, BigDecimal> sum = new TreeMap<>();
            Map<String, Integer> count = new TreeMap<>();
            for (Invoice inv : invoices.findAll()) {
                YearMonth m = YearMonth.of(inv.getBillingYear(), inv.getBillingMonth());
                if (m.isBefore(first) || m.isAfter(last)) continue;
                if (!inProject.test(inv.getProjectId() == null ? null : projectName.get(inv.getProjectId()))) continue;
                sum.merge(inv.getCurrency(), inv.getTotalAmount(), BigDecimal::add);
                count.merge(inv.getCurrency(), 1, Integer::sum);
            }
            invoiced = sum.entrySet().stream().map(x -> new Amount(x.getKey(), x.getValue(), count.get(x.getKey()))).toList();
        }

        // ---- every change made in the period, by kind (Audit Log only)
        List<Activity> activity = null;
        if (Access.can(Permission.AUDIT)) {
            ZoneId zone = ZoneId.systemDefault();
            Map<String, Long> byAction = audit.findByOccurredAtGreaterThanEqualAndOccurredAtLessThan(from.atStartOfDay(zone).toInstant(), to.plusDays(1).atStartOfDay(zone).toInstant())
                    .stream().filter(a -> a.getUsername() != null && !"system".equals(a.getUsername()))
                    .collect(Collectors.groupingBy(AuditEntry::getAction, Collectors.counting()));
            activity = byAction.entrySet().stream().sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                    .limit(12).map(x -> new Activity(x.getKey(), x.getValue())).toList();
        }

        return new PeriodReview(from, to, hcStart, hcEnd, joined, dropped, resigned, left, waiting,
                started, ended, opened, filled, cancelled, invoiced, activity);
    }

    private static boolean working(Employee e, LocalDate hire, LocalDate d) {
        return hire != null && !hire.isAfter(d) && (e.getLastWorkingDay() == null || !e.getLastWorkingDay().isBefore(d));
    }

    private static boolean in(LocalDate d, LocalDate from, LocalDate to) { return d != null && !d.isBefore(from) && !d.isAfter(to); }

    private static Person person(Employee e, LocalDate date, String project) {
        return new Person(e.getId(), e.getEmployeeId(), e.getFullName(), date, project);
    }

}
