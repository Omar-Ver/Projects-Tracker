package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** One row of the activity log: who did what, and when. */
@Entity
@Table(name = "audit_log")
public class AuditEntry {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false)
    private Instant occurredAt = Instant.now();
    @Column(length = 60)
    private String username;
    @Column(nullable = false, length = 60)
    private String action;
    @Column(length = 40)
    private String entityType;
    @Column(length = 100)
    private String entityRef;
    @Column(length = 1000)
    private String details;
    /** Database id of the record (project, PO, employee...) for its change-history timeline. */
    private Long entityId;
    /** Done by a delegate acting for this user (their username); empty otherwise. */
    @Column(length = 100)
    private String onBehalfOf;

    protected AuditEntry() {}
    public AuditEntry(String username, String action, String entityType, Long entityId, String entityRef, String details) {
        this.username = username; this.action = action; this.entityType = entityType;
        this.entityId = entityId; this.entityRef = entityRef;
        this.details = details != null && details.length() > 1000 ? details.substring(0, 997) + "..." : details;
    }

    public String getOnBehalfOf() { return onBehalfOf; }
    public void setOnBehalfOf(String v) { this.onBehalfOf = v; }
    public Long getId() { return id; }
    public Instant getOccurredAt() { return occurredAt; }
    public String getUsername() { return username; }
    public String getAction() { return action; }
    public String getEntityType() { return entityType; }
    public String getEntityRef() { return entityRef; }
    public String getDetails() { return details; }
    public Long getEntityId() { return entityId; }
}
