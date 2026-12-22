package com.poms.domain;

import jakarta.persistence.*;

import java.time.LocalDate;

/** A dashboard alert one user has put away until a date. */
@Entity
@Table(name = "alert_snoozes")
public class AlertSnooze {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 100)
    private String username;
    @Column(name = "alert_key", nullable = false, length = 100)
    private String alertKey;
    @Column(name = "until_date", nullable = false)
    private LocalDate until;

    protected AlertSnooze() {}
    public AlertSnooze(String username, String alertKey) { this.username = username; this.alertKey = alertKey; }
    public Long getId() { return id; }
    public String getUsername() { return username; }
    public String getAlertKey() { return alertKey; }
    public LocalDate getUntil() { return until; }
    public void setUntil(LocalDate v) { this.until = v; }
}
