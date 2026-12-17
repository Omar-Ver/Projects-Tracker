package com.poms.domain;

import jakarta.persistence.*;

import java.time.Instant;

/**
 * A request to re-hire a blacklisted person: from their Re-hire button (source REHIRE) or from Add candidate when the
 * phone or e-mail matched them (source ADD). payload holds the re-hire details as JSON; they are carried out when
 * someone allowed to approve says yes.
 */
@Entity
@Table(name = "rehire_approvals")
public class RehireApproval {
    public enum Status { PENDING, APPROVED, DECLINED, WITHDRAWN }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "employee_id")
    private Employee employee;
    @Column(nullable = false, length = 10)
    private String source;
    @Column(nullable = false, columnDefinition = "TEXT")
    private String payload;
    @Column(length = 500)
    private String summary;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Status status = Status.PENDING;
    @Column(nullable = false, length = 100)
    private String requestedBy;
    @Column(nullable = false)
    private Instant requestedAt = Instant.now();
    @Column(length = 100)
    private String decidedBy;
    private Instant decidedAt;
    @Column(length = 500)
    private String decisionNote;

    protected RehireApproval() {}
    public RehireApproval(Employee employee, String source, String payload, String summary, String requestedBy) {
        this.employee = employee; this.source = source; this.payload = payload; this.summary = summary; this.requestedBy = requestedBy;
    }

    public void decide(Status status, String by, String note) {
        this.status = status; this.decidedBy = by; this.decidedAt = Instant.now(); this.decisionNote = note;
    }

    public Long getId() { return id; }
    public Employee getEmployee() { return employee; }
    public void setEmployee(Employee employee) { this.employee = employee; }
    public String getSource() { return source; }
    public String getPayload() { return payload; }
    public String getSummary() { return summary; }
    public Status getStatus() { return status; }
    public String getRequestedBy() { return requestedBy; }
    public Instant getRequestedAt() { return requestedAt; }
    public String getDecidedBy() { return decidedBy; }
    public Instant getDecidedAt() { return decidedAt; }
    public String getDecisionNote() { return decisionNote; }
}
