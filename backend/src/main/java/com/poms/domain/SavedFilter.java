package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** A named set of filter values (JSON) saved by one user for one screen. */
@Entity
@Table(name = "saved_filters")
public class SavedFilter {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, length = 100)
    private String username;
    @Column(nullable = false, length = 30)
    private String scope;
    @Column(nullable = false, length = 80)
    private String name;
    @Column(nullable = false, length = 4000)
    private String filters;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    /** Shared: everyone who can open the screen sees it in their list (only the owner changes or deletes it). */
    @Column(nullable = false)
    private boolean shared;

    protected SavedFilter() {}
    public SavedFilter(String username, String scope, String name, String filters) {
        this.username = username; this.scope = scope; this.name = name; this.filters = filters;
    }
    public Long getId() { return id; }
    public String getUsername() { return username; }
    public String getScope() { return scope; }
    public String getName() { return name; }
    public String getFilters() { return filters; }
    public void setFilters(String filters) { this.filters = filters; }
    public Instant getCreatedAt() { return createdAt; }
    public boolean isShared() { return shared; }
    public void setShared(boolean shared) { this.shared = shared; }
}
