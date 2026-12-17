package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.EmployeeRepository;
import com.poms.repository.HireDateReminderRepository;
import com.poms.repository.VacantPositionRepository;
import com.poms.security.Access;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.*;

/**
 * The pop-up for positions filled before the hiring date was known, for users who get the "Hiring date to set"
 * notification: straight away, then every 2 days until the date is set (or on a later date the user picks).
 */
@Service
public class HireDateReminderService {

    static final int EVERY_DAYS = 2;

    public record DueReminder(Long employeePk, String employeeId, String name, String role, LocalDate filledOn,
                              String projectName, String poNumber, String lineNumber) {}

    private final EmployeeRepository employees;
    private final VacantPositionRepository vacancies;
    private final HireDateReminderRepository reminders;
    private final ClockService clock;

    public HireDateReminderService(EmployeeRepository employees, VacantPositionRepository vacancies, HireDateReminderRepository reminders, ClockService clock) {
        this.employees = employees; this.vacancies = vacancies; this.reminders = reminders; this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<DueReminder> due() {
        String user = AuditService.currentUser();
        if (user == null || !Access.notified(Permission.NOTIFY_HIRE_DATE)) return List.of();
        LocalDate today = clock.today();
        Map<Long, LocalDate> snoozed = new HashMap<>();
        for (HireDateReminder r : reminders.findByUsername(user)) snoozed.put(r.getEmployeeId(), r.getRemindOn());
        return employees.findAll().stream()
                .filter(e -> e.isHireDatePending() && e.getStatus() != EmployeeStatus.RESIGNED)
                .filter(e -> !snoozed.getOrDefault(e.getId(), today).isAfter(today))
                .sorted(Comparator.comparing(Employee::getFullName))
                .map(e -> {
                    VacantPosition v = vacancies.findByFilledById(e.getId()).stream().filter(x -> x.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
                    PoLineItem li = v == null ? null : v.getLineItem();
                    Project p = v == null ? null : v.effectiveProject();
                    return new DueReminder(e.getId(), e.getEmployeeId(), e.getFullName(), e.getRole(), e.getHireDate(),
                            p == null ? null : p.getName(), li == null ? null : li.getPurchaseOrder().getPoNumber(), li == null ? null : li.getLineNumber());
                }).toList();
    }

    /** Remind this user again on a date (after today), or in 2 days when no date is given. */
    @Transactional
    public void snooze(List<Long> employeeIds, LocalDate on) {
        String user = AuditService.currentUser();
        if (user == null || !Access.notified(Permission.NOTIFY_HIRE_DATE))
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You don't get these reminders.", null);
        LocalDate today = clock.today();
        if (on != null && !on.isAfter(today))
            throw ApiException.rule("Pick a later date.", Map.of("remindOn", "The reminder date must be after today (" + today + ")."));
        LocalDate when = on != null ? on : today.plusDays(EVERY_DAYS);
        for (Long id : new LinkedHashSet<>(employeeIds)) {
            if (!employees.existsById(id)) continue;
            HireDateReminder r = reminders.findByUsernameAndEmployeeId(user, id).orElseGet(() -> new HireDateReminder(user, id, when));
            r.setRemindOn(when);
            reminders.save(r);
        }
    }
}
