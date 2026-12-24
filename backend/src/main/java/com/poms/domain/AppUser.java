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

    /** Given to this person on top of their role; always included in {@link #permissions} too. */
    @Column(nullable = false, length = 4000)
    private String extraPermissions = "";
    /** What they are called, e.g. "Senior Recruiter": separate from the role, and gives no access. */
    @Column(length = 100)
    private String title;

    /** Set by an administrator; shown on the user's own profile. */
    @Column(length = 30)
    private String hrCode;
    @Column(length = 200)
    private String email;

    /** A second name they picked for signing in (never an e-mail). {@link #username} stays their account name everywhere. */
    @Column(unique = true, length = 30)
    private String loginName;

    public String getLoginName() { return loginName; }
    public void setLoginName(String loginName) { this.loginName = loginName; }

    /** The festive looks they switched off for this season: "where:design-season", separated by commas. */
    @Column(length = 200)
    private String festiveOff;

    public String getFestiveOff() { return festiveOff; }
    public void setFestiveOff(String festiveOff) { this.festiveOff = festiveOff; }

    /** The styles they picked of festive designs that have several: "where:design:style", separated by commas. */
    @Column(length = 200)
    private String festiveStyle;

    public String getFestiveStyle() { return festiveStyle; }
    public void setFestiveStyle(String festiveStyle) { this.festiveStyle = festiveStyle; }

    /** The festive designs whose guide they have seen, separated by commas. */
    @Column(length = 200)
    private String festiveSeen;

    public String getFestiveSeen() { return festiveSeen; }
    public void setFestiveSeen(String festiveSeen) { this.festiveSeen = festiveSeen; }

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

    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }

    public java.util.Set<Permission> getExtraPermissionSet() { return parse(extraPermissions); }

    /** What the role gives plus the extras; an extra the role gives by now is no longer one. */
    public void setPermissionSet(java.util.Set<Permission> ofRole, java.util.Set<Permission> extras) {
        java.util.Set<Permission> own = java.util.EnumSet.noneOf(Permission.class);
        own.addAll(extras); own.removeAll(ofRole);
        this.extraPermissions = join(own);
        java.util.Set<Permission> all = java.util.EnumSet.noneOf(Permission.class);
        all.addAll(ofRole); all.addAll(own);
        this.permissions = join(all);
    }

    public java.util.Set<Permission> getPermissionSet() { return parse(permissions); }

    private static java.util.Set<Permission> parse(String permissions) {
        java.util.Set<Permission> out = java.util.EnumSet.noneOf(Permission.class);
        for (String p : permissions.split(",")) {
            try { if (!p.isBlank()) out.add(Permission.valueOf(p.trim())); } catch (IllegalArgumentException ignored) { /* retired permission */ }
        }
        return out;
    }

    /** Exactly these, with no extras. */
    public void setPermissionSet(java.util.Set<Permission> set) { this.permissions = join(set); this.extraPermissions = ""; }

    private static String join(java.util.Set<Permission> set) {
        return set.stream().sorted().map(Enum::name).collect(java.util.stream.Collectors.joining(","));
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
