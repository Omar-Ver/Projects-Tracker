package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/** A percentage salary increase for one person, effective on a date (scheduled ahead or applied right away). */
@Entity
@Table(name = "salary_changes")
public class SalaryChange {
    public enum Status { SCHEDULED, APPLIED, CANCELLED }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "employee_id")
    private Employee employee;
    @Column(nullable = false, length = 40) private String batchId;
    @Column(nullable = false) private LocalDate effectiveDate;
    @Column(name = "increase_pct", nullable = false, precision = 7, scale = 3) private BigDecimal increasePct;
    @Column(precision = 14, scale = 2) private BigDecimal oldSalary;
    @Column(precision = 14, scale = 2) private BigDecimal newSalary;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 20) private Status status = Status.SCHEDULED;
    @Column(length = 200) private String sourceFile;
    @Column(length = 100) private String createdBy;
    @Column(nullable = false) private Instant createdAt = Instant.now();
    private Instant appliedAt;

    protected SalaryChange() {}
    public SalaryChange(Employee employee, String batchId, LocalDate effectiveDate, BigDecimal increasePct, String sourceFile, String createdBy) {
        this.employee = employee; this.batchId = batchId; this.effectiveDate = effectiveDate; this.increasePct = increasePct;
        this.sourceFile = sourceFile; this.createdBy = createdBy;
    }

    public void markApplied(BigDecimal oldSalary, BigDecimal newSalary) {
        this.oldSalary = oldSalary; this.newSalary = newSalary; this.status = Status.APPLIED; this.appliedAt = Instant.now();
    }
    /** Undo an application (system date moved back before the effective date). */
    public void markScheduled() { this.status = Status.SCHEDULED; this.appliedAt = null; this.oldSalary = null; this.newSalary = null; }
    public void cancel() { this.status = Status.CANCELLED; }

    public Long getId() { return id; }
    public Employee getEmployee() { return employee; }
    /** Merge: moves to the employee record that is kept. */
    public void setEmployee(Employee employee) { this.employee = employee; }
    public String getBatchId() { return batchId; }
    public LocalDate getEffectiveDate() { return effectiveDate; }
    public BigDecimal getIncreasePct() { return increasePct; }
    public BigDecimal getOldSalary() { return oldSalary; }
    public BigDecimal getNewSalary() { return newSalary; }
    public Status getStatus() { return status; }
    public String getSourceFile() { return sourceFile; }
    public String getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getAppliedAt() { return appliedAt; }
}
