package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.LocalDate;

@Entity
@Table(name = "invoice_lines")
public class InvoiceLine {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "invoice_id")
    private Invoice invoice;
    @Column(nullable = false) private String poNumber;
    @Column(nullable = false) private String lineNumber;
    private String lineDescription;
    @Column(nullable = false) private String employeeCode;
    @Column(nullable = false) private String employeeName;
    @Column(nullable = false) private LocalDate periodFrom;
    @Column(nullable = false) private LocalDate periodTo;
    @Column(nullable = false) private int activeDays;
    @Column(nullable = false) private int totalDays;
    @Column(nullable = false, precision = 14, scale = 2) private BigDecimal monthlyRate;
    @Column(nullable = false, precision = 16, scale = 2) private BigDecimal amount;
    /** SERVICE (monthly, pro-rata) or REWARD (one-time). */
    @Column(name = "line_type", nullable = false, length = 20) private String lineType = "SERVICE";
    private Long rewardId;
    @Column(length = 500) private String note;
    /** Cost split on this row: null, ONE_OFF (one month) or ONGOING (a period); colours the billing sheet. */
    @Column(length = 20) private String adjustment;

    protected InvoiceLine() {}
    public InvoiceLine(String poNumber, String lineNumber, String lineDescription, String employeeCode, String employeeName,
                       LocalDate periodFrom, LocalDate periodTo, int activeDays, int totalDays,
                       BigDecimal monthlyRate, BigDecimal amount) {
        this.poNumber = poNumber; this.lineNumber = lineNumber; this.lineDescription = lineDescription;
        this.employeeCode = employeeCode; this.employeeName = employeeName; this.periodFrom = periodFrom;
        this.periodTo = periodTo; this.activeDays = activeDays; this.totalDays = totalDays;
        this.monthlyRate = monthlyRate; this.amount = amount;
    }

    void setInvoice(Invoice invoice) { this.invoice = invoice; }
    public Long getId() { return id; }
    public String getPoNumber() { return poNumber; }
    public String getLineNumber() { return lineNumber; }
    public String getLineDescription() { return lineDescription; }
    public String getEmployeeCode() { return employeeCode; }
    public String getEmployeeName() { return employeeName; }
    public LocalDate getPeriodFrom() { return periodFrom; }
    public LocalDate getPeriodTo() { return periodTo; }
    public int getActiveDays() { return activeDays; }
    public int getTotalDays() { return totalDays; }
    public BigDecimal getMonthlyRate() { return monthlyRate; }
    public BigDecimal getAmount() { return amount; }
    public String getLineType() { return lineType; }
    public Long getRewardId() { return rewardId; }
    public String getNote() { return note; }
    public String getAdjustment() { return adjustment; }
    public InvoiceLine withAdjustment(String adjustment) { this.adjustment = adjustment; return this; }
    public InvoiceLine withMeta(String lineType, Long rewardId, String note) {
        this.lineType = lineType == null ? "SERVICE" : lineType; this.rewardId = rewardId; this.note = note; return this;
    }
}
