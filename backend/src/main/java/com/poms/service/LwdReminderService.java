package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.EmployeeRepository;
import com.poms.repository.LwdReminderRepository;
import com.poms.repository.PoAssignmentRepository;
import com.poms.security.Access;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;

/**
 * The pop-up for people resigned without a last working day, for users who get the "Resigned without a last working
 * day" notification: first at the start of the month after the resignation was recorded, then every week until the
 * date is set (or on a date the user picks).
 */
@Service
public class LwdReminderService {

    static final int EVERY_DAYS = 7;

    public record DueReminder(Long employeePk, String employeeId, String name, String role, String reason,
                              LocalDate recordedOn, String projectName, String poNumber, Boolean replacementRequested) {}

    private final EmployeeRepository employees;
    private final PoAssignmentRepository assignments;
    private final LwdReminderRepository reminders;
    private final ClockService clock;

    public LwdReminderService(EmployeeRepository employees, PoAssignmentRepository assignments, LwdReminderRepository reminders, ClockService clock) {
        this.employees = employees; this.assignments = assignments; this.reminders = reminders; this.clock = clock;
    }

    /** First reminder: the 1st of the month after the resignation was recorded (now, for ones recorded before this existed). */
    static LocalDate firstReminder(LocalDate recordedOn, LocalDate today) {
        return recordedOn == null ? today : YearMonth.from(recordedOn).plusMonths(1).atDay(1);
    }

    @Transactional(readOnly = true)
    public List<DueReminder> due() {
        String user = AuditService.currentUser();
        if (user == null || !Access.notified(Permission.NOTIFY_MISSING_LWD)) return List.of();
        LocalDate today = clock.today();
        Map<Long, LocalDate> snoozed = new HashMap<>();
        for (LwdReminder r : reminders.findByUsername(user)) snoozed.put(r.getEmployeeId(), r.getRemindOn());
        Map<Long, PoAssignment> current = new HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails()) if (a.isActive()) current.putIfAbsent(a.getEmployee().getId(), a);
        return employees.findAll().stream()
                .filter(e -> e.getStatus() == EmployeeStatus.RESIGNING && e.getLastWorkingDay() == null)
                .filter(e -> !snoozed.getOrDefault(e.getId(), firstReminder(e.getResignationRecordedOn(), today)).isAfter(today))
                .sorted(Comparator.comparing(Employee::getFullName))
                .map(e -> {
                    PoAssignment a = current.get(e.getId());
                    return new DueReminder(e.getId(), e.getEmployeeId(), e.getFullName(), e.getRole(), e.getResignationReason(),
                            e.getResignationRecordedOn(), a == null ? null : a.effectiveProject().getName(),
                            a == null ? null : a.getLineItem().getPurchaseOrder().getPoNumber(), e.getReplacementRequested());
                }).toList();
    }

    /** Remind this user again on a date (after today), or in a week when no date is given. */
    @Transactional
    public void snooze(List<Long> employeeIds, LocalDate on) {
        String user = AuditService.currentUser();
        if (user == null || !Access.notified(Permission.NOTIFY_MISSING_LWD))
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You don't get these reminders.", null);
        LocalDate today = clock.today();
        if (on != null && !on.isAfter(today))
            throw ApiException.rule("Pick a later date.", Map.of("remindOn", "The reminder date must be after today (" + today + ")."));
        LocalDate when = on != null ? on : today.plusDays(EVERY_DAYS);
        for (Long id : new LinkedHashSet<>(employeeIds)) {
            if (!employees.existsById(id)) continue;
            LwdReminder r = reminders.findByUsernameAndEmployeeId(user, id).orElseGet(() -> new LwdReminder(user, id, when));
            r.setRemindOn(when);
            reminders.save(r);
        }
    }
}
