package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/** Links an employee to a PO line item for a date range. Active row = current PO; closed rows = PO history. */
@Entity
@Table(name = "po_assignments")
public class PoAssignment {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "employee_id")
    private Employee employee;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "line_item_id")
    private PoLineItem lineItem;
    @Column(nullable = false)
    private LocalDate startDate;
    private LocalDate endDate;
    /** Project this person works under on the PO; null = the PO's own project. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id")
    private Project project;
    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal monthlyRate;
    @Column(nullable = false)
    private boolean active = true;
    private String endReason;
    /** Entered on purpose for dates after the PO ended: billed past the PO end (otherwise billing stops at the PO end). */
    @Column(name = "bill_past_po_end", nullable = false)
    private boolean billPastPoEnd;
    /** Confirmed: still invoiced on the PO after its end, through this day (as far as the line's money goes). */
    @Column(name = "past_end_until")
    private LocalDate pastEndUntil;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    protected PoAssignment() {}
    public PoAssignment(Employee employee, PoLineItem lineItem, LocalDate startDate, BigDecimal monthlyRate) {
        this.employee = employee; this.lineItem = lineItem; this.startDate = startDate; this.monthlyRate = monthlyRate;
    }

    /** Close this assignment (moves it to the PO history log). */
    public void close(LocalDate endDate, String reason) {
        this.endDate = endDate; this.active = false; this.endReason = reason;
    }

    /** Undo a close (used when a simulated date moves back before the LWD). */
    public void reopen() {
        this.endDate = null; this.active = true; this.endReason = null;
    }

    public Project getProject() { return project; }
    public void setProject(Project project) { this.project = project; }
    public void setLineItem(PoLineItem lineItem) { this.lineItem = lineItem; }
    public boolean isBillPastPoEnd() { return billPastPoEnd; }
    public void setBillPastPoEnd(boolean v) { this.billPastPoEnd = v; }
    public LocalDate getPastEndUntil() { return pastEndUntil; }
    public void setPastEndUntil(LocalDate d) { this.pastEndUntil = d; }

    /**
     * The last day this entry can be billed: its own end and the person's last working day, and the PO end unless the
     * entry was entered on purpose for dates after the PO ended. Null = open.
     */
    public LocalDate billableUntil() {
        LocalDate end = endDate == null ? employee.getLastWorkingDay()
                : employee.getLastWorkingDay() == null || endDate.isBefore(employee.getLastWorkingDay()) ? endDate : employee.getLastWorkingDay();
        LocalDate poEnd = lineItem.getPurchaseOrder().getEndDate();
        if (pastEndUntil != null && poEnd != null && pastEndUntil.isAfter(poEnd)) poEnd = pastEndUntil;
        if (billPastPoEnd && endDate != null) return end;
        return end == null ? poEnd : poEnd == null || end.isBefore(poEnd) ? end : poEnd;
    }
    /** Merge: the assignment moves to the employee record that is kept. */
    public void setEmployee(Employee employee) { this.employee = employee; }
    public Project effectiveProject() { return project != null ? project : lineItem.getPurchaseOrder().getProject(); }
    public Long getId() { return id; }
    public Employee getEmployee() { return employee; }
    public PoLineItem getLineItem() { return lineItem; }
    public LocalDate getStartDate() { return startDate; }
    public void setStartDate(LocalDate startDate) { this.startDate = startDate; }
    public LocalDate getEndDate() { return endDate; }
    public void setEndDate(LocalDate endDate) { this.endDate = endDate; }
    public BigDecimal getMonthlyRate() { return monthlyRate; }
    public void setMonthlyRate(BigDecimal monthlyRate) { this.monthlyRate = monthlyRate; }
    public boolean isActive() { return active; }
    public String getEndReason() { return endReason; }
    public Instant getCreatedAt() { return createdAt; }
}
