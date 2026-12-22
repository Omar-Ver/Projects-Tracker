package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.YearMonth;

/** A one-time reward for one person, billed once on the invoice of {@code billingYear}/{@code billingMonth}. */
@Entity
@Table(name = "employee_rewards")
public class EmployeeReward {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "employee_id")
    private Employee employee;
    /** The PO line the reward is billed against (its PO gives the PO number and currency). */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "line_item_id")
    private PoLineItem lineItem;
    @Column(nullable = false) private int billingYear;
    @Column(nullable = false) private int billingMonth;
    @Column(nullable = false, precision = 14, scale = 2) private BigDecimal amount;
    @Column(length = 100) private String reference;
    @Column(length = 500) private String note;
    @Column(length = 100) private String createdBy;
    @Column(nullable = false) private Instant createdAt = Instant.now();

    protected EmployeeReward() {}
    public EmployeeReward(Employee employee, PoLineItem lineItem, YearMonth month, BigDecimal amount,
                          String reference, String note, String createdBy) {
        this.employee = employee; this.lineItem = lineItem; this.billingYear = month.getYear();
        this.billingMonth = month.getMonthValue(); this.amount = amount; this.reference = reference;
        this.note = note; this.createdBy = createdBy;
    }

    public Long getId() { return id; }
    public Employee getEmployee() { return employee; }
    /** Merge: moves to the employee record that is kept. */
    public void setEmployee(Employee employee) { this.employee = employee; }
    public PoLineItem getLineItem() { return lineItem; }
    /** Correction: the person was on the wrong line by mistake. */
    public void setLineItem(PoLineItem lineItem) { this.lineItem = lineItem; }
    public int getBillingYear() { return billingYear; }
    public int getBillingMonth() { return billingMonth; }
    public YearMonth getMonth() { return YearMonth.of(billingYear, billingMonth); }
    public BigDecimal getAmount() { return amount; }
    public String getReference() { return reference; }
    public String getNote() { return note; }
    public String getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
}
