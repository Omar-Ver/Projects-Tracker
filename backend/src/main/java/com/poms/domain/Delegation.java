package com.poms.domain;

import jakarta.persistence.*;

import java.time.Instant;
import java.time.LocalDate;
import java.util.EnumSet;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Some of a user's permissions lent to another user for a period (both days included). The other user has them only
 * while "acting for" the delegator, and what they do then is recorded as on the delegator's behalf.
 */
@Entity
@Table(name = "delegations")
public class Delegation {

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.EAGER, optional = false) @JoinColumn(name = "delegator_id")
    private AppUser delegator;
    @ManyToOne(fetch = FetchType.EAGER, optional = false) @JoinColumn(name = "delegate_id")
    private AppUser delegate;
    @Column(nullable = false, length = 4000)
    private String permissions = "";
    @Column(nullable = false)
    private LocalDate startDate;
    @Column(nullable = false)
    private LocalDate endDate;
    @Column(length = 500)
    private String reason;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    private Instant revokedAt;
    @Column(length = 100)
    private String revokedBy;

    protected Delegation() {}

    public Delegation(AppUser delegator, AppUser delegate, Set<Permission> permissions, LocalDate startDate, LocalDate endDate, String reason) {
        this.delegator = delegator; this.delegate = delegate; this.startDate = startDate; this.endDate = endDate; this.reason = reason;
        setPermissionSet(permissions);
    }

    public Set<Permission> getPermissionSet() {
        Set<Permission> out = EnumSet.noneOf(Permission.class);
        for (String p : permissions.split(",")) {
            try { if (!p.isBlank()) out.add(Permission.valueOf(p.trim())); } catch (IllegalArgumentException ignored) { /* retired permission */ }
        }
        return out;
    }

    public void setPermissionSet(Set<Permission> set) {
        this.permissions = set.stream().sorted().map(Enum::name).collect(Collectors.joining(","));
    }

    /** Within its dates and not ended early (the delegator's own state is checked by the service). */
    public boolean runsOn(LocalDate day) { return revokedAt == null && !day.isBefore(startDate) && !day.isAfter(endDate); }

    public void revoke(String by) { this.revokedAt = Instant.now(); this.revokedBy = by; }

    public Long getId() { return id; }
    public AppUser getDelegator() { return delegator; }
    public AppUser getDelegate() { return delegate; }
    public LocalDate getStartDate() { return startDate; }
    public LocalDate getEndDate() { return endDate; }
    public String getReason() { return reason; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getRevokedAt() { return revokedAt; }
    public String getRevokedBy() { return revokedBy; }
}
