package com.poms.domain;

import jakarta.persistence.*;

import java.math.BigDecimal;

/** The company's monthly revenue target for a year, in one currency. */
@Entity
@Table(name = "revenue_targets")
public class RevenueTarget {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "target_year", nullable = false)
    private int year;
    @Column(nullable = false, length = 10)
    private String currency;
    @Column(name = "monthly_amount", nullable = false, precision = 18, scale = 2)
    private BigDecimal monthlyAmount;

    protected RevenueTarget() {}
    public RevenueTarget(int year, String currency) { this.year = year; this.currency = currency; }
    public Long getId() { return id; }
    public int getYear() { return year; }
    public String getCurrency() { return currency; }
    public BigDecimal getMonthlyAmount() { return monthlyAmount; }
    public void setMonthlyAmount(BigDecimal v) { this.monthlyAmount = v; }
}
