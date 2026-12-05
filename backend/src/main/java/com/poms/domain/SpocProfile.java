package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** Details of a Project SPOC. POs point to it by name (purchase_orders.spoc_name, case-insensitive). */
@Entity
@Table(name = "spoc_profiles")
public class SpocProfile {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, unique = true, length = 150)
    private String name;
    @Column(length = 200)
    private String email;
    @Column(length = 50)
    private String phone;
    @Column(length = 150)
    private String jobTitle;
    @Column(length = 150)
    private String organization;
    @Column(length = 2000)
    private String notes;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    @Column(nullable = false)
    private Instant updatedAt = Instant.now();

    protected SpocProfile() {}
    public SpocProfile(String name) { this.name = name; }

    public Long getId() { return id; }
    public String getName() { return name; }
    public void setName(String v) { this.name = v; }
    public String getEmail() { return email; }
    public void setEmail(String v) { this.email = v; }
    public String getPhone() { return phone; }
    public void setPhone(String v) { this.phone = v; }
    public String getJobTitle() { return jobTitle; }
    public void setJobTitle(String v) { this.jobTitle = v; }
    public String getOrganization() { return organization; }
    public void setOrganization(String v) { this.organization = v; }
    public String getNotes() { return notes; }
    public void setNotes(String v) { this.notes = v; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void touch() { this.updatedAt = Instant.now(); }
}
