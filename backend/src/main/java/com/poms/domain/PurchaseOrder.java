package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "purchase_orders")
public class PurchaseOrder {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, unique = true, length = 50)
    private String poNumber;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "project_id")
    private Project project;
    @Column(nullable = false)
    private LocalDate startDate;
    @Column(nullable = false)
    private LocalDate endDate;
    @Column(nullable = false, length = 3)
    private String currency = "USD";
    @Enumerated(EnumType.STRING) @Column(nullable = false)
    private PoStatus status = PoStatus.ACTIVE;
    /** Single point of contact for this PO (optional). */
    @Column(length = 150)
    private String spocName;
    @Column(length = 200)
    private String spocEmail;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    @OneToMany(mappedBy = "purchaseOrder", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("lineNumber ASC")
    private List<PoLineItem> lineItems = new ArrayList<>();

    protected PurchaseOrder() {}
    public PurchaseOrder(String poNumber, Project project, LocalDate startDate, LocalDate endDate, String currency) {
        this.poNumber = poNumber; this.project = project; this.startDate = startDate;
        this.endDate = endDate; this.currency = currency == null ? "USD" : currency;
    }

    public void addLineItem(PoLineItem item) { item.setPurchaseOrder(this); lineItems.add(item); }

    /** PO total value = sum of the line item budget allocations. */
    public BigDecimal getTotalValue() {
        return lineItems.stream().map(PoLineItem::getAllocatedAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
    }

    /**
     * The status people see: an active PO whose end date has passed shows as ENDED (worked out from the date, never
     * stored, so extending the end date makes it active again). Closed POs stay CLOSED.
     */
    public String displayStatus(LocalDate today) {
        return status == PoStatus.ACTIVE && today != null && endDate != null && endDate.isBefore(today) ? "ENDED" : status.name();
    }

    public Long getId() { return id; }
    public String getPoNumber() { return poNumber; }
    public void setPoNumber(String poNumber) { this.poNumber = poNumber; }
    public Project getProject() { return project; }
    public void setProject(Project project) { this.project = project; }
    public LocalDate getStartDate() { return startDate; }
    public void setStartDate(LocalDate startDate) { this.startDate = startDate; }
    public LocalDate getEndDate() { return endDate; }
    public void setEndDate(LocalDate endDate) { this.endDate = endDate; }
    public String getCurrency() { return currency; }
    public void setCurrency(String currency) { this.currency = currency; }
    public PoStatus getStatus() { return status; }
    public void setStatus(PoStatus status) { this.status = status; }
    public Instant getCreatedAt() { return createdAt; }
    public List<PoLineItem> getLineItems() { return lineItems; }
    public String getSpocName() { return spocName; }
    public void setSpocName(String v) { this.spocName = v; }
    public String getSpocEmail() { return spocEmail; }
    public void setSpocEmail(String v) { this.spocEmail = v; }
}
