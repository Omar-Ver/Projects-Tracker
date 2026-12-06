package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/**
 * An open slot on a PO line item, created when a departing employee needs a replacement, or opened by hand.
 * A position opened before its PO arrives has no line item yet ("PO missing"): it belongs to its project only
 * until a PO line is assigned.
 */
@Entity
@Table(name = "vacant_positions")
public class VacantPosition {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "line_item_id")
    private PoLineItem lineItem;
    @Column(precision = 14, scale = 2)
    private BigDecimal monthlyRate;
    @Column(name = "job_role", nullable = false)
    private String role;
    @Enumerated(EnumType.STRING) @Column(nullable = false)
    private VacancyStatus status = VacancyStatus.OPEN;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "vacated_by_employee_id")
    private Employee vacatedBy;
    private LocalDate availableFrom;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "filled_by_employee_id")
    private Employee filledBy;
    private LocalDate filledAt;
    @Column(precision = 14, scale = 2)
    private BigDecimal positionBudget;
    /** Recruiting notes, e.g. "2 | Pending feedback" or "CVs required". */
    @Column(length = 500)
    private String notes;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id")
    private Project project;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    // why, when and by whom it was cancelled (null unless cancelled)
    @Column(length = 500)
    private String cancelReason;
    private Instant cancelledAt;
    @Column(length = 100)
    private String cancelledBy;

    public void cancel(String reason, String by) {
        this.status = VacancyStatus.CANCELLED; this.cancelReason = reason; this.cancelledAt = Instant.now(); this.cancelledBy = by;
    }
    public String getCancelReason() { return cancelReason; }
    public Instant getCancelledAt() { return cancelledAt; }
    public String getCancelledBy() { return cancelledBy; }

    public BigDecimal getPositionBudget() { return positionBudget; }
    public void setPositionBudget(BigDecimal v) { this.positionBudget = v; }
    public String getNotes() { return notes; }
    public Project getProject() { return project; }
    public void setProject(Project project) { this.project = project; }
    public Project effectiveProject() {
        if (project != null) return project;
        return lineItem == null ? null : lineItem.getPurchaseOrder().getProject();
    }
    /** False while the position is waiting for its PO. */
    public boolean hasPo() { return lineItem != null; }
    /** Puts the position on a PO line (when its PO arrives). */
    public void setLineItem(PoLineItem lineItem) { this.lineItem = lineItem; }
    public void setNotes(String v) { this.notes = v; }

    protected VacantPosition() {}
    public VacantPosition(PoLineItem lineItem, BigDecimal monthlyRate, String role, Employee vacatedBy, LocalDate availableFrom) {
        this.lineItem = lineItem; this.monthlyRate = monthlyRate; this.role = role;
        this.vacatedBy = vacatedBy; this.availableFrom = availableFrom;
    }

    public void fill(Employee employee, LocalDate date) {
        this.status = VacancyStatus.FILLED; this.filledBy = employee; this.filledAt = date;
    }

    /** Merge: the person who filled it is now the kept employee record (status and date unchanged). */
    public void fillBy(Employee employee) { this.filledBy = employee; }

    /** Undo a fill (used when the hire who filled it is deleted). */
    public void reopen() { this.status = VacancyStatus.OPEN; this.filledBy = null; this.filledAt = null; }

    public Long getId() { return id; }
    public PoLineItem getLineItem() { return lineItem; }
    public BigDecimal getMonthlyRate() { return monthlyRate; }
    public String getRole() { return role; }
    public VacancyStatus getStatus() { return status; }
    public void setStatus(VacancyStatus status) { this.status = status; }
    public Employee getVacatedBy() { return vacatedBy; }
    public void setVacatedBy(Employee vacatedBy) { this.vacatedBy = vacatedBy; }
    public void setMonthlyRate(BigDecimal monthlyRate) { this.monthlyRate = monthlyRate; }
    public void setRole(String role) { this.role = role; }
    public LocalDate getAvailableFrom() { return availableFrom; }
    public void setAvailableFrom(LocalDate availableFrom) { this.availableFrom = availableFrom; }
    public Employee getFilledBy() { return filledBy; }
    public LocalDate getFilledAt() { return filledAt; }
    public Instant getCreatedAt() { return createdAt; }
}
