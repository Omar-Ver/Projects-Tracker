package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "app_users")
public class AppUser {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, unique = true, length = 60)
    private String username;
    @Column(nullable = false, length = 150)
    private String fullName;
    @Column(nullable = false, length = 100)
    private String passwordHash;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 20)
    private UserRole role;
    @Column(nullable = false)
    private boolean enabled = true;
    @Column(nullable = false)
    private boolean mustChangePassword = true;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    private Instant lastLoginAt;
    /** Comma-separated {@link Permission} names. */
    @Column(nullable = false, length = 2000)
    private String permissions = "";
    /** The role this user has; null = permissions picked by hand ("Custom"). Its permissions are copied to the user. */
    @ManyToOne(fetch = FetchType.EAGER)
    @JoinColumn(name = "role_id")
    private AppRole appRole;

    /** Set by an administrator; shown on the user's own profile. */
    @Column(length = 30)
    private String hrCode;
    @Column(length = 200)
    private String email;

    public String getHrCode() { return hrCode; }
    public void setHrCode(String hrCode) { this.hrCode = hrCode; }
    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }

    public AppRole getAppRole() { return appRole; }
    public void setAppRole(AppRole appRole) { this.appRole = appRole; }

    protected AppUser() {}
    public AppUser(String username, String fullName, String passwordHash, UserRole role) {
        this.username = username; this.fullName = fullName; this.passwordHash = passwordHash; this.role = role;
        setPermissionSet(role.defaults());
    }

    public java.util.Set<Permission> getPermissionSet() {
        java.util.Set<Permission> out = java.util.EnumSet.noneOf(Permission.class);
        for (String p : permissions.split(",")) {
            try { if (!p.isBlank()) out.add(Permission.valueOf(p.trim())); } catch (IllegalArgumentException ignored) { /* retired permission */ }
        }
        return out;
    }

    public void setPermissionSet(java.util.Set<Permission> set) {
        this.permissions = set.stream().sorted().map(Enum::name).collect(java.util.stream.Collectors.joining(","));
    }

    public boolean has(Permission p) { return getPermissionSet().contains(p); }

    public Long getId() { return id; }
    public String getUsername() { return username; }
    public String getFullName() { return fullName; }
    public void setFullName(String fullName) { this.fullName = fullName; }
    public String getPasswordHash() { return passwordHash; }
    public void setPasswordHash(String passwordHash) { this.passwordHash = passwordHash; }
    public UserRole getRole() { return role; }
    public void setRole(UserRole role) { this.role = role; }
    public boolean isEnabled() { return enabled; }
    public void setEnabled(boolean enabled) { this.enabled = enabled; }
    public boolean isMustChangePassword() { return mustChangePassword; }
    public void setMustChangePassword(boolean mustChangePassword) { this.mustChangePassword = mustChangePassword; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getLastLoginAt() { return lastLoginAt; }
    public void setLastLoginAt(Instant lastLoginAt) { this.lastLoginAt = lastLoginAt; }
}
