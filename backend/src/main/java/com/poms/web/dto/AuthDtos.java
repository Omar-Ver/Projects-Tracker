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
    public record UserDto(Long id, String username, String fullName, String role, String roleLabel,
                          List<String> permissions, boolean enabled, boolean mustChangePassword,
                          Instant lastLoginAt, Instant createdAt) {}

    public record MeResponse(boolean authenticated, UserDto user, List<String> permissions) {}

    public record ChangePasswordRequest(
            @NotBlank(message = "Current password is required") String currentPassword,
            @NotBlank @Size(min = 8, max = 100, message = "Use at least 8 characters") String newPassword) {}

    public record CreateUserRequest(
            @NotBlank(message = "Username is required")
            @Pattern(regexp = "^[A-Za-z0-9._@-]{3,60}$", message = "3-60 characters: letters, digits, . _ @ -") String username,
            @NotBlank(message = "Full name is required") @Size(max = 150) String fullName,
            @NotBlank(message = "Role is required") String role,
            /* optional: defaults to the role's preset */
            List<String> permissions,
            /* optional: leave empty to generate a temporary password */
            @Size(min = 8, max = 100, message = "Use at least 8 characters") String password) {}

    public record UpdateUserRequest(
            @NotBlank(message = "Full name is required") @Size(max = 150) String fullName,
            @NotBlank(message = "Role is required") String role,
            /* optional: defaults to the role's preset */
            List<String> permissions,
            boolean enabled) {}

    /** Returned once when an admin creates a user or resets a password, so they can pass it on. */
    public record UserWithPassword(UserDto user, String temporaryPassword) {}

    public record PermissionInfo(String key, String label, String description) {}
    public record RoleInfo(String key, String label, List<String> permissions) {}
    public record Catalog(List<RoleInfo> roles, List<PermissionInfo> permissions) {}

    public record DemoAccount(String username, String fullName, String roleLabel) {}
}
