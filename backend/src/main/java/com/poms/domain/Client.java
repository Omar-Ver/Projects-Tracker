package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** A client the company works for (e.g. Vodafone Egypt). Its projects hold its POs, SPOCs, positions and staff. */
@Entity
@Table(name = "clients")
public class Client {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 150)
    private String name;
    @Column(nullable = false, length = 150, unique = true)
    private String nameNormalized;
    @Column(length = 8)
    private String code;
    @Column(length = 20)
    private String color;
    @Column(length = 3)
    private String defaultCurrency;
    @Column(length = 1000)
    private String notes;
    /** The current picture in client_logos; null = its coloured initials are shown. */
    private Long logoId;
    /** Seen only by the users in client_viewers, the roles in client_viewer_roles and administrators (see ClientVisibility). */
    @Column(nullable = false)
    private boolean restricted;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    protected Client() {}
    public Client(String name) { setName(name); }

    public static String normalize(String name) { return name == null ? null : name.trim().toLowerCase(java.util.Locale.ROOT); }

    public Long getId() { return id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name.trim(); this.nameNormalized = normalize(name); }
    public String getNameNormalized() { return nameNormalized; }
    public String getCode() { return code; }
    public void setCode(String code) { this.code = code; }
    public String getColor() { return color; }
    public void setColor(String color) { this.color = color; }
    public String getDefaultCurrency() { return defaultCurrency; }
    public void setDefaultCurrency(String defaultCurrency) { this.defaultCurrency = defaultCurrency; }
    public String getNotes() { return notes; }
    public void setNotes(String notes) { this.notes = notes; }
    public boolean isRestricted() { return restricted; }
    public void setRestricted(boolean restricted) { this.restricted = restricted; }
    public Long getLogoId() { return logoId; }
    public void setLogoId(Long logoId) { this.logoId = logoId; }
    public Instant getCreatedAt() { return createdAt; }
}
