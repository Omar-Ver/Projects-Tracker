package com.poms.service;

import com.poms.config.AppProperties;
import com.poms.domain.Employee;
import com.poms.domain.EmployeeStatus;
import com.poms.domain.PoAssignment;
import com.poms.repository.EmployeeRepository;
import com.poms.repository.PoAssignmentRepository;
import com.poms.web.dto.SystemDtos.LifecycleResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Module C - the daily resignation job.
 * <ul>
 *   <li>RESIGNING -> RESIGNED once today is after the Last Working Day; the active PO assignment is
 *       closed on the LWD (moves to PO history). Open replacement vacancies stay open for backfill;
 *       without a replacement the line item slot is simply released.</li>
 *   <li>Runs on a cron (default 00:05 daily), at startup and lazily on the first API request of a new day
 *       ("state check on load"). For someone looking at a simulated date it is worked out for them alone and undone again.</li>
 * </ul>
 */
@Service
public class LifecycleService {

    private static final Logger log = LoggerFactory.getLogger(LifecycleService.class);

    private final EmployeeRepository employees;
    private final PoAssignmentRepository assignments;
    private final ClockService clock;
    private final AppProperties props;
    private final AuditService audit;
    private final SalaryIncreaseService salaries;
    @org.springframework.beans.factory.annotation.Autowired private org.springframework.transaction.PlatformTransactionManager transactions;
    @org.springframework.beans.factory.annotation.Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;
    private volatile LocalDate lastRunFor;

    public LifecycleService(EmployeeRepository employees, PoAssignmentRepository assignments,
                            ClockService clock, AppProperties props, AuditService audit, SalaryIncreaseService salaries) {
        this.employees = employees; this.assignments = assignments; this.clock = clock; this.props = props;
        this.audit = audit; this.salaries = salaries;
    }

    @Scheduled(cron = "${poms.lifecycle-cron:0 5 0 * * *}")
    public void scheduledRun() {
        LifecycleResult r = runNow();
        log.info("Daily lifecycle job for {}: {} employee(s) resigned", r.runDate(), r.resignedEmployeeIds().size());
    }

    @EventListener(ApplicationReadyEvent.class)
    public void onStartup() { runNow(); }

    /** Cheap guard called before reads: runs the job at most once per (system) day. */
    public void ensureCurrent() {
        if (!clock.isViewing() && !clock.realToday().equals(lastRunFor)) runNow();
    }

    /** One at a time: each changes, and then releases, the same rows. */
    private final java.util.concurrent.locks.ReentrantLock simulating = new java.util.concurrent.locks.ReentrantLock(true);
    private Boolean postgres;

    /**
     * Do this as if today were that day: the daily job's changes up to it are there for this work only, then everything is
     * rolled back. Gives up rather than hold up someone really changing one of the same people.
     */
    public <T> T asOf(LocalDate date, java.util.function.Function<LifecycleResult, T> work) {
        simulating.lock();
        try {
            for (int attempt = 1; ; attempt++) {
                boolean[] started = {false};
                try {
                    return clock.viewing(date, () -> new org.springframework.transaction.support.TransactionTemplate(transactions).execute(tx -> {
                        tx.setRollbackOnly();
                        if (onPostgres()) jdbc.execute("SET LOCAL lock_timeout = '600ms'");
                        LifecycleResult r = com.poms.security.ClientVisibility.unrestricted(() -> { LifecycleResult x = run(date); employees.flush(); return x; });
                        started[0] = true;
                        if (r.messages().isEmpty()) simulating.unlock();   // nothing differs by then: no rows are held
                        return work.apply(r);
                    }));
                } catch (org.springframework.dao.PessimisticLockingFailureException e) {
                    if (started[0] || attempt == 4) throw e;
                }
            }
        } finally { if (simulating.isHeldByCurrentThread()) simulating.unlock(); }
    }

    private boolean onPostgres() {
        if (postgres == null) postgres = jdbc.execute((java.sql.Connection c) -> c.getMetaData().getDatabaseProductName().startsWith("PostgreSQL"));
        return postgres;
    }

    /** What the job would do by that day, without doing it. */
    public LifecycleResult preview(LocalDate date) { return asOf(date, r -> r); }

    /** Opens its own transaction: the schedule, startup and first-request paths call this from inside the class, where @Transactional does nothing. */
    public synchronized LifecycleResult runNow() {
        // for everyone, whoever's request happens to start it (only messages for people they may see go back: see SystemController)
        return com.poms.security.ClientVisibility.unrestricted(
                () -> new org.springframework.transaction.support.TransactionTemplate(transactions).execute(tx -> { LifecycleResult r = run(clock.realToday()); lastRunFor = r.runDate(); return r; }));
    }

    private LifecycleResult run(LocalDate today) {
        List<String> resigned = new ArrayList<>();
        List<String> messages = new ArrayList<>();

        for (Employee e : employees.findDueForResignation(today)) {
            e.setStatus(EmployeeStatus.RESIGNED);
            assignments.findFirstByEmployeeIdAndActiveTrue(e.getId())
                    .ifPresent(a -> a.close(e.getLastWorkingDay(), "RESIGNED"));
            resigned.add(e.getEmployeeId());
            messages.add(e.getEmployeeId() + " (" + e.getFullName() + ") moved to RESIGNED - last working day was " + e.getLastWorkingDay());
            audit.recordSystem("STATUS_RESIGNED", "Employee", e.getId(), e.getEmployeeId(),
                    "RESIGNING → RESIGNED by the daily job (system date " + today + ", last working day " + e.getLastWorkingDay() + ")");
        }

        // Date simulation can move "today" backwards. Keep state a pure function of the date:
        // anyone resigned by the job whose LWD has not actually passed yet goes back to RESIGNING.
        if (props.allowDateSimulation()) {
            for (Employee e : employees.findByStatus(EmployeeStatus.RESIGNED)) {
                if (e.getLastWorkingDay() != null && !today.isAfter(e.getLastWorkingDay())) {
                    reopenLastAssignment(e);
                    e.setStatus(EmployeeStatus.RESIGNING);
                    messages.add(e.getEmployeeId() + " reverted to RESIGNING (system date moved before LWD " + e.getLastWorkingDay() + ")");
                    audit.recordSystem("STATUS_REVERTED", "Employee", e.getId(), e.getEmployeeId(),
                            "RESIGNED → RESIGNING (system date moved back to " + today + ")");
                }
            }
        }
        // Scheduled salary increases whose date has come (and, with the simulator, ones dated after a moved-back date).
        if (props.allowDateSimulation()) messages.addAll(salaries.revertFuture(today));
        messages.addAll(salaries.applyDue(today));
        return new LifecycleResult(today, resigned, messages);
    }

    private void reopenLastAssignment(Employee e) {
        List<PoAssignment> list = assignments.findByEmployeeIdOrderByStartDateDesc(e.getId());
        if (list.stream().anyMatch(PoAssignment::isActive)) return;
        list.stream()
                .filter(a -> "RESIGNED".equals(a.getEndReason()))
                .max(Comparator.comparing(PoAssignment::getStartDate))
                .ifPresent(PoAssignment::reopen);
    }
}
