package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * For one month or a period, the cost of a person's own PO line (their assignment) is divided between that line and
 * other PO lines. The shares are fractions of the unit price and add up to 1, so the total billed always equals the
 * person's unit price; if the unit price changes, every share follows it.
 */
@Entity
@Table(name = "cost_splits")
public class CostSplit {
    public static final String ACTIVE = "ACTIVE", CANCELLED = "CANCELLED";

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "employee_id")
    private Employee employee;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "assignment_id")
    private PoAssignment assignment;
    @Column(nullable = false) private LocalDate startDate;
    @Column(nullable = false) private LocalDate endDate;
    @Column(nullable = false, length = 20) private String status = ACTIVE;
    @Column(nullable = false, precision = 14, scale = 2) private BigDecimal unitPrice;
    @Column(length = 500) private String note;
    @Column(length = 100) private String createdBy;
    @Column(nullable = false) private Instant createdAt = Instant.now();
    @Column(length = 500) private String cancelReason;
    @Column(length = 100) private String cancelledBy;
    private Instant cancelledAt;
    @OneToMany(mappedBy = "split", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("id ASC")
    private List<CostSplitShare> shares = new ArrayList<>();

    protected CostSplit() {}
    public CostSplit(Employee employee, PoAssignment assignment, LocalDate startDate, LocalDate endDate,
                     BigDecimal unitPrice, String note, String createdBy) {
        this.employee = employee; this.assignment = assignment; this.startDate = startDate; this.endDate = endDate;
        this.unitPrice = unitPrice; this.note = note; this.createdBy = createdBy;
    }

    public void addShare(CostSplitShare s) { s.setSplit(this); shares.add(s); }
    public boolean isActive() { return ACTIVE.equals(status); }
    public void cancel(String reason, String by) {
        this.status = CANCELLED; this.cancelReason = reason; this.cancelledBy = by; this.cancelledAt = Instant.now();
    }

    public Long getId() { return id; }
    public Employee getEmployee() { return employee; }
    /** Merge: moves to the employee record that is kept. */
    public void setEmployee(Employee employee) { this.employee = employee; }
    public PoAssignment getAssignment() { return assignment; }
    /** A price change from a date splits the allocation in two: the part of the split after it moves to the new one. */
    public void setAssignment(PoAssignment assignment) { this.assignment = assignment; }
    public LocalDate getStartDate() { return startDate; }
    public LocalDate getEndDate() { return endDate; }
    public void setEndDate(LocalDate endDate) { this.endDate = endDate; }
    public String getStatus() { return status; }
    public BigDecimal getUnitPrice() { return unitPrice; }
    public String getNote() { return note; }
    public String getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
    public String getCancelReason() { return cancelReason; }
    public String getCancelledBy() { return cancelledBy; }
    public Instant getCancelledAt() { return cancelledAt; }
    public List<CostSplitShare> getShares() { return shares; }
}
