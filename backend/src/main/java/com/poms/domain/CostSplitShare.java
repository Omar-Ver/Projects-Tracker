package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;

/** One PO line's part of a cost split: a fraction of the person's unit price (the amount entered is kept too). */
@Entity
@Table(name = "cost_split_shares")
public class CostSplitShare {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "split_id")
    private CostSplit split;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "line_item_id")
    private PoLineItem lineItem;
    @Column(nullable = false, precision = 12, scale = 10) private BigDecimal fraction;
    @Column(nullable = false, precision = 14, scale = 2) private BigDecimal amount;

    protected CostSplitShare() {}
    public CostSplitShare(PoLineItem lineItem, BigDecimal fraction, BigDecimal amount) {
        this.lineItem = lineItem; this.fraction = fraction; this.amount = amount;
    }

    void setSplit(CostSplit split) { this.split = split; }
    public Long getId() { return id; }
    public CostSplit getSplit() { return split; }
    public PoLineItem getLineItem() { return lineItem; }
    public BigDecimal getFraction() { return fraction; }
    public BigDecimal getAmount() { return amount; }
}
