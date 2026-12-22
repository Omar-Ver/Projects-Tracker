package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** One note on a candidate's profile. Notes pile up (newest shown on the profile); the author may edit one for 48 hours. */
@Entity
@Table(name = "employee_notes")
public class EmployeeNote {
    /** How long after writing a note its author may still change it. */
    public static final java.time.Duration EDITABLE_FOR = java.time.Duration.ofHours(48);

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "employee_id")
    private Employee employee;
    @Column(nullable = false, length = 2000) private String text;
    @Column(nullable = false, length = 100) private String createdBy;
    @Column(length = 150) private String createdByName;
    @Column(nullable = false) private Instant createdAt = Instant.now();
    private Instant editedAt;

    protected EmployeeNote() {}
    public EmployeeNote(Employee employee, String text, String createdBy, String createdByName) {
        this.employee = employee; this.text = text; this.createdBy = createdBy; this.createdByName = createdByName;
    }

    public Long getId() { return id; }
    public Employee getEmployee() { return employee; }
    public void setEmployee(Employee employee) { this.employee = employee; }
    public String getText() { return text; }
    public String getCreatedBy() { return createdBy; }
    public String getCreatedByName() { return createdByName; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getEditedAt() { return editedAt; }
    public Instant editableUntil() { return createdAt.plus(EDITABLE_FOR); }
    public boolean editableNow(Instant now) { return now.isBefore(editableUntil()); }
    public void edit(String text, Instant at) { this.text = text; this.editedAt = at; }
}
