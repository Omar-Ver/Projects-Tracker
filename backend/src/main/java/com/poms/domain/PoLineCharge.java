package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/**
 * A charge or adjustment billed on a PO line without a candidate (always with a reason). It is billed like a person
 * on that line: {@code monthlyAmount} per month, pro-rated by day over {@code startDate}..{@code endDate}.
 */
@Entity
@Table(name = "po_line_charges")
public class PoLineCharge {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "line_item_id")
    private PoLineItem lineItem;
    @Column(nullable = false) private LocalDate startDate;
    @Column(nullable = false) private LocalDate endDate;
    @Column(nullable = false, precision = 14, scale = 2) private BigDecimal monthlyAmount;
    @Column(nullable = false, length = 500) private String reason;
    @Column(length = 100) private String createdBy;
    @Column(nullable = false) private Instant createdAt = Instant.now();

    protected PoLineCharge() {}
    public PoLineCharge(PoLineItem lineItem, LocalDate startDate, LocalDate endDate, BigDecimal monthlyAmount, String reason, String createdBy) {
        this.lineItem = lineItem; this.startDate = startDate; this.endDate = endDate; this.monthlyAmount = monthlyAmount;
        this.reason = reason; this.createdBy = createdBy;
    }

    public Long getId() { return id; }
    public PoLineItem getLineItem() { return lineItem; }
    public LocalDate getStartDate() { return startDate; }
    public LocalDate getEndDate() { return endDate; }
    public BigDecimal getMonthlyAmount() { return monthlyAmount; }
    public String getReason() { return reason; }
    public String getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
}
