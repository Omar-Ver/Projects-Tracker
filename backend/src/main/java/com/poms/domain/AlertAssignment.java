package com.poms.domain;

import jakarta.persistence.*;

import java.time.Instant;

/** A dashboard alert given to a colleague; one at a time per alert. */
@Entity
@Table(name = "alert_assignments")
public class AlertAssignment {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "alert_key", nullable = false, length = 100)
    private String alertKey;
    @Column(name = "assigned_to", nullable = false, length = 100)
    private String assignedTo;
    @Column(name = "assigned_by", nullable = false, length = 100)
    private String assignedBy;
    @Column(length = 500)
    private String note;
    @Column(nullable = false, length = 300)
    private String title;
    @Column(length = 500)
    private String detail;
    @Column(length = 300)
    private String link;
    @Column(name = "assigned_at", nullable = false)
    private Instant assignedAt = Instant.now();

    protected AlertAssignment() {}
    public AlertAssignment(String alertKey) { this.alertKey = alertKey; }
    public void give(String to, String by, String note, String title, String detail, String link) {
        this.assignedTo = to; this.assignedBy = by; this.note = note; this.title = title; this.detail = detail; this.link = link;
        this.assignedAt = Instant.now();
    }
    public Long getId() { return id; }
    public String getAlertKey() { return alertKey; }
    public String getAssignedTo() { return assignedTo; }
    public String getAssignedBy() { return assignedBy; }
    public String getNote() { return note; }
    public String getTitle() { return title; }
    public String getDetail() { return detail; }
    public String getLink() { return link; }
    public Instant getAssignedAt() { return assignedAt; }
}
