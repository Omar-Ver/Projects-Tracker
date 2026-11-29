package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;

/** A billable slot definition on a PO, e.g. "Line 10 - Senior Java Developer x 3 @ 9,000/month". */
@Entity
@Table(name = "po_line_items")
public class PoLineItem {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "purchase_order_id")
    private PurchaseOrder purchaseOrder;
    @Column(nullable = false, length = 20)
    private String lineNumber;
    @Column(nullable = false)
    private String description;
    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal monthlyRate;
    @Column(nullable = false, precision = 12, scale = 6)
    private BigDecimal headcount;
    @Column(nullable = false, precision = 16, scale = 2)
    private BigDecimal allocatedAmount;
    @Column(precision = 14, scale = 2)
    private BigDecimal positionBudget;

    protected PoLineItem() {}
    public PoLineItem(String lineNumber, String description, BigDecimal monthlyRate, BigDecimal headcount, BigDecimal allocatedAmount) {
        this.lineNumber = lineNumber; this.description = description; this.monthlyRate = monthlyRate;
        this.headcount = headcount; this.allocatedAmount = allocatedAmount;
    }

    public Long getId() { return id; }
    public PurchaseOrder getPurchaseOrder() { return purchaseOrder; }
    void setPurchaseOrder(PurchaseOrder purchaseOrder) { this.purchaseOrder = purchaseOrder; }
    public String getLineNumber() { return lineNumber; }
    public void setLineNumber(String lineNumber) { this.lineNumber = lineNumber; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public BigDecimal getMonthlyRate() { return monthlyRate; }
    public void setMonthlyRate(BigDecimal monthlyRate) { this.monthlyRate = monthlyRate; }
    public BigDecimal getHeadcount() { return headcount; }
    public void setHeadcount(BigDecimal headcount) { this.headcount = headcount; }
    public BigDecimal getPositionBudget() { return positionBudget; }
    public void setPositionBudget(BigDecimal positionBudget) { this.positionBudget = positionBudget; }
    public BigDecimal getAllocatedAmount() { return allocatedAmount; }
    public void setAllocatedAmount(BigDecimal allocatedAmount) { this.allocatedAmount = allocatedAmount; }
}
