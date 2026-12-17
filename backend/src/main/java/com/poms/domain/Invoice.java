package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/** An issued invoice: an immutable snapshot of a generated monthly invoice preview. */
@Entity
@Table(name = "invoices")
public class Invoice {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, unique = true)
    private String invoiceNumber;
    @Column(nullable = false)
    private int billingYear;
    @Column(nullable = false)
    private int billingMonth;
    private Long projectId;
    private String poNumber;
    @Column(nullable = false, precision = 16, scale = 2)
    private BigDecimal totalAmount;
    @Column(nullable = false, length = 3)
    private String currency;
    @Column(nullable = false)
    private Instant issuedAt = Instant.now();
    @OneToMany(mappedBy = "invoice", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("poNumber ASC, lineNumber ASC, periodFrom ASC")
    private List<InvoiceLine> lines = new ArrayList<>();

    protected Invoice() {}
    public Invoice(String invoiceNumber, int billingYear, int billingMonth, Long projectId, String poNumber,
                   BigDecimal totalAmount, String currency) {
        this.invoiceNumber = invoiceNumber; this.billingYear = billingYear; this.billingMonth = billingMonth;
        this.projectId = projectId; this.poNumber = poNumber; this.totalAmount = totalAmount; this.currency = currency;
    }

    public void addLine(InvoiceLine line) { line.setInvoice(this); lines.add(line); }
    /** Takes one PO's lines off (that PO was deleted) and re-totals; returns how many lines were removed. */
    public int dropPo(String po) {
        int before = lines.size();
        lines.removeIf(l -> l.getPoNumber() != null && l.getPoNumber().equalsIgnoreCase(po));
        totalAmount = lines.stream().map(InvoiceLine::getAmount).reduce(BigDecimal.ZERO, BigDecimal::add);
        return before - lines.size();
    }

    public Long getId() { return id; }
    public String getInvoiceNumber() { return invoiceNumber; }
    public int getBillingYear() { return billingYear; }
    public int getBillingMonth() { return billingMonth; }
    public Long getProjectId() { return projectId; }
    public String getPoNumber() { return poNumber; }
    public BigDecimal getTotalAmount() { return totalAmount; }
    public String getCurrency() { return currency; }
    public Instant getIssuedAt() { return issuedAt; }
    public List<InvoiceLine> getLines() { return lines; }
}
