package com.poms.domain;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.EnumSet;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * A named set of permissions that an administrator creates and assigns to users. Built-in roles stand for the
 * original presets ({@link #getPreset()}); "Administrator" always keeps every permission.
 */
@Entity
@Table(name = "roles")
public class AppRole {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, unique = true, length = 80)
    private String name;
    @Column(length = 300)
    private String description;
    /** Comma-separated {@link Permission} names. */
    @Column(nullable = false, length = 2000)
    private String permissions = "";
    @Enumerated(EnumType.STRING) @Column(length = 20)
    private UserRole preset;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    protected AppRole() {}
    public AppRole(String name, String description, Set<Permission> permissions) {
        this.name = name; this.description = description; setPermissionSet(permissions);
    }

    public Set<Permission> getPermissionSet() {
        Set<Permission> out = EnumSet.noneOf(Permission.class);
        for (String p : permissions.split(",")) {
            try { if (!p.isBlank()) out.add(Permission.valueOf(p.trim())); } catch (IllegalArgumentException ignored) { /* retired */ }
        }
        return out;
    }

    public void setPermissionSet(Set<Permission> set) {
        this.permissions = set.stream().sorted().map(Enum::name).collect(Collectors.joining(","));
    }

    /** The built-in Administrator role: can't lose permissions or be deleted. */
    public boolean isAdministrator() { return preset == UserRole.ADMIN; }
    public boolean isBuiltIn() { return preset != null; }

    public Long getId() { return id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public UserRole getPreset() { return preset; }
    public Instant getCreatedAt() { return createdAt; }
}
