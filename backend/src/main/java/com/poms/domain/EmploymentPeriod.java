package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;
import java.time.LocalDate;

/**
 * An earlier employment of someone who was re-hired: kept when the re-hire starts a new period on the same profile,
 * so the old hire date, last working day, how and why they left stay on record.
 */
@Entity
@Table(name = "employment_periods")
public class EmploymentPeriod {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "employee_id")
    private Employee employee;
    /** Their Employee ID (HR code) and title during that period. */
    @Column(name = "employee_code", length = 50) private String employeeCode;
    @Column(name = "job_role") private String role;
    @Column(nullable = false) private LocalDate hireDate;
    private LocalDate lastWorkingDay;
    /** CONTRACT_END or null (resigned). */
    @Column(length = 20) private String exitType;
    @Column(length = 500) private String reason;
    /** The new hire date that started the next period. */
    @Column(nullable = false) private LocalDate rehiredOn;
    @Column(length = 100) private String createdBy;
    @Column(nullable = false) private Instant createdAt = Instant.now();

    protected EmploymentPeriod() {}

    public EmploymentPeriod(Employee e, LocalDate rehiredOn, String createdBy) {
        this.employee = e; this.employeeCode = e.getEmployeeId(); this.role = e.getRole(); this.hireDate = e.getHireDate();
        this.lastWorkingDay = e.getLastWorkingDay(); this.exitType = e.getExitType(); this.reason = e.getResignationReason();
        this.rehiredOn = rehiredOn; this.createdBy = createdBy;
    }

    public Long getId() { return id; }
    public Employee getEmployee() { return employee; }
    public void setEmployee(Employee employee) { this.employee = employee; }
    public String getEmployeeCode() { return employeeCode; }
    public String getRole() { return role; }
    public LocalDate getHireDate() { return hireDate; }
    public LocalDate getLastWorkingDay() { return lastWorkingDay; }
    public String getExitType() { return exitType; }
    public String getReason() { return reason; }
    public LocalDate getRehiredOn() { return rehiredOn; }
    public String getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
}
