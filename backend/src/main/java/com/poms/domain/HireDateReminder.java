package com.poms.domain;

import jakarta.persistence.*;
import java.time.LocalDate;

/** When one user wants to be reminded again about someone's missing last working day. */
@Entity
@Table(name = "hire_date_reminders")
public class HireDateReminder {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 100)
    private String username;
    @Column(name = "employee_id", nullable = false)
    private Long employeeId;
    @Column(name = "remind_on", nullable = false)
    private LocalDate remindOn;

    protected HireDateReminder() {}
    public HireDateReminder(String username, Long employeeId, LocalDate remindOn) {
        this.username = username; this.employeeId = employeeId; this.remindOn = remindOn;
    }
    public Long getId() { return id; }
    public String getUsername() { return username; }
    public Long getEmployeeId() { return employeeId; }
    public LocalDate getRemindOn() { return remindOn; }
    public void setRemindOn(LocalDate remindOn) { this.remindOn = remindOn; }
}
