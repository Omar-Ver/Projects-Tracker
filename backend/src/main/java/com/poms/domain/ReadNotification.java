package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** A notification one user has read; notifications that only inform are not shown to them again. */
@Entity
@Table(name = "read_notifications")
public class ReadNotification {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 100)
    private String username;
    /** e.g. VACANCY_FILLED */
    @Column(nullable = false, length = 40)
    private String kind;
    /** What it is about, e.g. "vacancy id:employee id" (a re-filled position notifies again). */
    @Column(name = "ref_key", nullable = false, length = 80)
    private String refKey;
    @Column(nullable = false)
    private Instant readAt = Instant.now();

    protected ReadNotification() {}
    public ReadNotification(String username, String kind, String refKey) {
        this.username = username; this.kind = kind; this.refKey = refKey;
    }
    public Long getId() { return id; }
    public String getUsername() { return username; }
    public String getKind() { return kind; }
    public String getRefKey() { return refKey; }
    public Instant getReadAt() { return readAt; }
}
