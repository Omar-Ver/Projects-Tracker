package com.poms.web.dto;

import jakarta.validation.constraints.*;

import java.time.Instant;

/** Sign-in, current user, password changes and user administration. */
public final class AuthDtos {
    private AuthDtos() {}

    public record LoginRequest(@NotBlank(message = "Username is required") String username,
                               @NotBlank(message = "Password is required") String password) {}

    public record UserDto(Long id, String username, String fullName, String role, boolean enabled,
                          boolean mustChangePassword, Instant lastLoginAt, Instant createdAt) {}

    /** What the signed-in user may do; the UI hides buttons accordingly (the server enforces it). */
    public record Permissions(boolean manage, boolean delete, boolean admin) {}

    public record MeResponse(boolean authenticated, UserDto user, Permissions permissions) {}

    public record ChangePasswordRequest(
            @NotBlank(message = "Current password is required") String currentPassword,
            @NotBlank @Size(min = 8, max = 100, message = "Use at least 8 characters") String newPassword) {}

    public record CreateUserRequest(
            @NotBlank(message = "Username is required")
            @Pattern(regexp = "^[A-Za-z0-9._@-]{3,60}$", message = "3-60 characters: letters, digits, . _ @ -") String username,
            @NotBlank(message = "Full name is required") @Size(max = 150) String fullName,
            @NotBlank(message = "Role is required") String role,
            /* optional: leave empty to generate a temporary password */
            @Size(min = 8, max = 100, message = "Use at least 8 characters") String password) {}

    public record UpdateUserRequest(
            @NotBlank(message = "Full name is required") @Size(max = 150) String fullName,
            @NotBlank(message = "Role is required") String role,
            boolean enabled) {}

    /** Returned once when an admin creates a user or resets a password, so they can pass it on. */
    public record UserWithPassword(UserDto user, String temporaryPassword) {}
}
