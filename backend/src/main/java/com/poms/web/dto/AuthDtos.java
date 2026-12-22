package com.poms.web.dto;

import jakarta.validation.constraints.*;

import java.time.Instant;
import java.util.List;

/** Sign-in, current user, password changes, users, roles and permissions. */
public final class AuthDtos {
    private AuthDtos() {}

    public record LoginRequest(@NotBlank(message = "Username is required") String username,
                               @NotBlank(message = "Password is required") String password) {}

    public record DemoLoginRequest(@NotBlank String username) {}

    /** {@code permissions}: PROJECTS, POS, EMPLOYEES, INVOICES, DELETE, AUDIT, ADMIN. */
    /** roleId: the role assigned (null = permissions picked by hand); roleLabel is that role's name. */
    public record UserDto(Long id, String username, String fullName, String role, String roleLabel,
                          List<String> permissions, boolean enabled, boolean mustChangePassword,
                          Instant lastLoginAt, Instant createdAt, Long roleId,
                          /* set by an administrator, shown on the user's own profile */ String hrCode, String email,
                          /* what they are called; not the role */ String title,
                          /* given to them on top of their role (part of permissions) */ List<String> extraPermissions,
                          /* the username they picked for signing in (null: none) */ String loginName) {}

    /** Your own username for signing in; empty removes it. */
    public record LoginNameRequest(@Size(max = 60, message = "At most 30 characters") String loginName) {}

    /** Fingerprint sign-in: one per device. */
    public record PasskeyDto(Long id, String label, Instant createdAt, Instant lastUsedAt) {}
    public record PasskeyStart(@NotBlank(message = "Enter your password") String password) {}
    public record PasskeyOptions(String challenge, String rpId, String site, String userHandle, String userName, String displayName, List<String> existing) {}
    /** What the browser returns, each part base64url. */
    public record PasskeyRegistration(@NotBlank @Size(max = 4000) String clientData, @NotBlank @Size(max = 8000) String authenticatorData,
                                      @NotBlank @Size(max = 2000) String publicKey, int algorithm, @Size(max = 80) String label) {}
    public record PasskeyLoginOptions(String challenge, String rpId) {}
    public record PasskeyAssertion(@NotBlank @Size(max = 1400) String id, @NotBlank @Size(max = 4000) String clientData,
                                   @NotBlank @Size(max = 4000) String authenticatorData, @NotBlank @Size(max = 2000) String signature) {}

    /** For whoever sets titles: names and titles only. */
    public record UserTitleDto(Long id, String fullName, String roleLabel, String title, boolean enabled) {}
    public record TitleRequest(@Size(max = 100, message = "At most 100 characters") String title) {}

    /** avatarId: the user's profile picture (null: none), for the top bar. */
    public record MeResponse(boolean authenticated, UserDto user, List<String> permissions, Long avatarId) {}

    public record ChangePasswordRequest(
            @NotBlank(message = "Current password is required") String currentPassword,
            @NotBlank @Size(min = 8, max = 100, message = "Use at least 8 characters") String newPassword) {}

    public record CreateUserRequest(
            @NotBlank(message = "Username is required")
            @Pattern(regexp = "^[A-Za-z0-9._@-]{3,60}$", message = "3-60 characters: letters, digits, . _ @ -") String username,
            @NotBlank(message = "Full name is required") @Size(max = 150) String fullName,
            /* legacy preset (ADMIN, PMO, ...) or CUSTOM; not needed when roleId is given */
            String role,
            /* used when no roleId is given: hand-picked permissions (defaults to the preset's) */
            List<String> permissions,
            /* optional: leave empty to generate a temporary password */
            @Size(min = 8, max = 100, message = "Use at least 8 characters") String password,
            /* the role to assign: its permissions are applied (and kept in step when the role changes) */
            Long roleId,
            @Size(max = 30, message = "At most 30 characters") String hrCode,
            @Email(message = "Enter a valid email address") @Size(max = 200) String email,
            @Size(max = 100, message = "At most 100 characters") String title,
            /* on top of the role's */ List<String> extraPermissions) {}

    /** hrCode / email / title / extraPermissions: null = keep the stored value (older clients don't send them); blank = clear. */
    public record UpdateUserRequest(
            @NotBlank(message = "Full name is required") @Size(max = 150) String fullName,
            String role,
            List<String> permissions,
            boolean enabled,
            Long roleId,
            @Size(max = 30, message = "At most 30 characters") String hrCode,
            @Email(message = "Enter a valid email address") @Size(max = 200) String email,
            @Size(max = 100, message = "At most 100 characters") String title,
            List<String> extraPermissions) {}

    /** Switch an account on or off without touching anything else. */
    public record UserStatusRequest(boolean enabled) {}

    /** Create or edit a role: a name and the permissions it grants (sections, fields, changes). */
    public record RoleRequest(
            @NotBlank(message = "Role name is required") @Size(max = 80, message = "At most 80 characters") String name,
            @Size(max = 300, message = "At most 300 characters") String description,
            List<String> permissions) {}

    /** builtIn: one of the original presets; administrator: the Administrator role (always every permission). */
    public record RoleDto(Long id, String name, String description, List<String> permissions, boolean builtIn,
                          boolean administrator, long users, Instant createdAt,
                          /* names of its users who have extra permissions of their own */ List<String> usersWithExtras) {}

    /** Returned once when an admin creates a user or resets a password, so they can pass it on. */
    public record UserWithPassword(UserDto user, String temporaryPassword) {}

    /** kind: SECTION (pages they can open), FIELD (sensitive fields they can see) or CHANGE (what they may change). */
    public record PermissionInfo(String key, String label, String description, String kind,
                                 /* notifications: the sections that let someone get it (any one) */ List<String> visibleWith,
                                 /* change permissions: their area, and the fields they are pointless without */ String area, List<String> needs) {}
    public record RoleInfo(String key, String label, List<String> permissions) {}
    /** roles = legacy presets; appRoles = the roles an administrator manages (assign these to users). */
    public record Catalog(List<RoleInfo> roles, List<PermissionInfo> permissions, List<RoleDto> appRoles) {}

    public record DemoAccount(String username, String fullName, String roleLabel) {}
}
