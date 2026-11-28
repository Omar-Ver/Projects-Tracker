package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.web.dto.AuthDtos.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Users and roles: sign-in lookup, self-service password change and administration. */
@Service
public class UserService implements UserDetailsService {

    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final AppUserRepository users;
    private final PasswordEncoder encoder;
    private final SettingsService settings;
    private final AuditService audit;

    public UserService(AppUserRepository users, PasswordEncoder encoder, SettingsService settings, AuditService audit) {
        this.users = users; this.encoder = encoder; this.settings = settings; this.audit = audit;
    }

    // ------------------------------------------------------------------ Spring Security lookup

    @Override
    @Transactional(readOnly = true)
    public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
        AppUser u = users.findByUsername(normalize(username)).orElseThrow(() -> new UsernameNotFoundException(username));
        return User.withUsername(u.getUsername()).password(u.getPasswordHash())
                .roles(u.getRole().name()).disabled(!u.isEnabled()).build();
    }

    // ------------------------------------------------------------------ current user

    @Transactional(readOnly = true)
    public MeResponse me(Authentication auth) {
        AppUser u = users.findByUsername(auth.getName()).orElse(null);
        if (u == null || !u.isEnabled()) return new MeResponse(false, null, null);
        return new MeResponse(true, dto(u), permissions(u.getRole()));
    }

    public Permissions permissions(UserRole role) {
        boolean admin = role == UserRole.ADMIN;
        boolean manager = role == UserRole.MANAGER;
        return new Permissions(admin || manager, admin || (manager && settings.managersCanDelete()), admin);
    }

    @Transactional
    public void recordLogin(String username) {
        users.findByUsername(username).ifPresent(u -> u.setLastLoginAt(Instant.now()));
        audit.record("SIGNED_IN", "User", username, null);
    }

    @Transactional
    public void changeOwnPassword(String username, ChangePasswordRequest req) {
        AppUser u = users.findByUsername(username).orElseThrow(() -> ApiException.notFound("User not found."));
        if (!encoder.matches(req.currentPassword(), u.getPasswordHash()))
            throw ApiException.rule("Current password is wrong.", Map.of("currentPassword", "This isn't your current password."));
        checkStrength(req.newPassword(), u.getUsername(), "newPassword");
        if (encoder.matches(req.newPassword(), u.getPasswordHash()))
            throw ApiException.rule("Choose a new password.", Map.of("newPassword", "The new password must be different from the current one."));
        u.setPasswordHash(encoder.encode(req.newPassword()));
        u.setMustChangePassword(false);
        audit.record("PASSWORD_CHANGED", "User", username, null);
    }

    @Transactional(readOnly = true)
    public boolean mustChangePassword(String username) {
        return users.findByUsername(username).map(AppUser::isMustChangePassword).orElse(false);
    }

    /** Current role and enabled flag, re-read on every request so admin changes apply immediately. */
    @Transactional(readOnly = true)
    public AppUser findActive(String username) {
        return users.findByUsername(username).filter(AppUser::isEnabled).orElse(null);
    }

    // ------------------------------------------------------------------ administration

    @Transactional(readOnly = true)
    public List<UserDto> list() {
        return users.findAllByOrderByUsernameAsc().stream().map(UserService::dto).toList();
    }

    @Transactional
    public UserWithPassword create(CreateUserRequest req) {
        String username = normalize(req.username());
        if (users.existsByUsername(username))
            throw ApiException.conflict("Username already taken.", Map.of("username", "A user called " + username + " already exists."));
        UserRole role = role(req.role());
        String password = req.password() == null || req.password().isBlank() ? generatePassword() : req.password();
        checkStrength(password, username, "password");
        AppUser u = users.save(new AppUser(username, req.fullName().trim(), encoder.encode(password), role));
        audit.record("USER_CREATED", "User", username, role.name());
        return new UserWithPassword(dto(u), password);
    }

    @Transactional
    public UserDto update(Long id, UpdateUserRequest req, String actingUser) {
        AppUser u = find(id);
        UserRole role = role(req.role());
        boolean self = u.getUsername().equals(actingUser);
        if (self && (!req.enabled() || role != u.getRole()))
            throw ApiException.rule("You can't disable your own account or change your own role. Ask another administrator.");
        boolean losesAdmin = u.getRole() == UserRole.ADMIN && u.isEnabled() && (role != UserRole.ADMIN || !req.enabled());
        if (losesAdmin && users.countByRoleAndEnabledTrue(UserRole.ADMIN) <= 1)
            throw ApiException.rule("This is the last active administrator. Make someone else an administrator first.");
        String changes = (u.getRole() != role ? "role " + u.getRole() + " → " + role + "; " : "")
                + (u.isEnabled() != req.enabled() ? (req.enabled() ? "enabled" : "disabled") : "");
        u.setFullName(req.fullName().trim());
        u.setRole(role);
        u.setEnabled(req.enabled());
        audit.record("USER_UPDATED", "User", u.getUsername(), changes.isBlank() ? "name updated" : changes);
        return dto(u);
    }

    @Transactional
    public UserWithPassword resetPassword(Long id) {
        AppUser u = find(id);
        String password = generatePassword();
        u.setPasswordHash(encoder.encode(password));
        u.setMustChangePassword(true);
        audit.record("PASSWORD_RESET", "User", u.getUsername(), "temporary password issued");
        return new UserWithPassword(dto(u), password);
    }

    @Transactional
    public void delete(Long id, String actingUser) {
        AppUser u = find(id);
        if (u.getUsername().equals(actingUser)) throw ApiException.rule("You can't delete your own account.");
        if (u.getRole() == UserRole.ADMIN && u.isEnabled() && users.countByRoleAndEnabledTrue(UserRole.ADMIN) <= 1)
            throw ApiException.rule("This is the last active administrator and can't be deleted.");
        users.delete(u);
        audit.record("USER_DELETED", "User", u.getUsername(), u.getRole().name());
    }

    /** First start on an empty database: create the initial administrator. Returns the password used. */
    @Transactional
    public String bootstrapAdmin(String username, String configuredPassword) {
        String password = configuredPassword == null || configuredPassword.isBlank() ? generatePassword() : configuredPassword;
        AppUser u = new AppUser(normalize(username), "Administrator", encoder.encode(password), UserRole.ADMIN);
        u.setMustChangePassword(true);
        users.save(u);
        audit.record("USER_CREATED", "User", u.getUsername(), "initial administrator");
        return password;
    }

    /** Recovery (ADMIN_RESET): make sure this account exists, is enabled, is ADMIN and has this password. */
    @Transactional
    public void recoverAdmin(String username, String password) {
        String name = normalize(username);
        AppUser u = users.findByUsername(name)
                .orElseGet(() -> users.save(new AppUser(name, "Administrator", encoder.encode(password), UserRole.ADMIN)));
        u.setPasswordHash(encoder.encode(password));
        u.setRole(UserRole.ADMIN);
        u.setEnabled(true);
        u.setMustChangePassword(true);
        audit.record("ADMIN_RECOVERED", "User", name, "access restored with ADMIN_RESET");
    }

    public long count() { return users.count(); }

    // ------------------------------------------------------------------ helpers

    private AppUser find(Long id) {
        return users.findById(id).orElseThrow(() -> ApiException.notFound("User " + id + " not found."));
    }

    private static UserRole role(String role) {
        try {
            return UserRole.valueOf(role.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw ApiException.rule("Unknown role.", Map.of("role", "Role must be ADMIN, MANAGER or VIEWER."));
        }
    }

    private static void checkStrength(String password, String username, String field) {
        if (password.length() < 8)
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "Password too short.", Map.of(field, "Use at least 8 characters."));
        if (password.equalsIgnoreCase(username) || !password.matches(".*[A-Za-z].*") || !password.matches(".*\\d.*"))
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "Password too weak.",
                    Map.of(field, "Mix letters and numbers, and don't use the username."));
    }

    static String normalize(String username) { return username == null ? "" : username.trim().toLowerCase(Locale.ROOT); }

    private static String generatePassword() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 14; i++) sb.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        // guarantee at least one digit (first half) and one letter (second half)
        String digits = "23456789", letters = "abcdefghijkmnpqrstuvwxyz";
        sb.setCharAt(RANDOM.nextInt(7), digits.charAt(RANDOM.nextInt(digits.length())));
        sb.setCharAt(7 + RANDOM.nextInt(7), letters.charAt(RANDOM.nextInt(letters.length())));
        return sb.toString();
    }

    static UserDto dto(AppUser u) {
        return new UserDto(u.getId(), u.getUsername(), u.getFullName(), u.getRole().name(), u.isEnabled(),
                u.isMustChangePassword(), u.getLastLoginAt(), u.getCreatedAt());
    }
}
