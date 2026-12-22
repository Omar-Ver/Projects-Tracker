package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.AppRole;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.UserRole;
import com.poms.repository.AppRoleRepository;
import com.poms.repository.AppUserRepository;
import com.poms.security.LoginAttemptService;
import com.poms.web.dto.AuthDtos.*;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;

/** Users, role presets and permissions: sign-in lookup, self-service password change and administration. */
@Service
public class UserService implements UserDetailsService {

    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    /** Accounts created when DEMO_LOGINS=true, offered as one-click sign-in on the login page. */
    public static final List<String[]> DEMO_USERS = List.of(
            new String[]{"admin@advansys-esc.com", "Demo Administrator", "ADMIN"},
            new String[]{"finance@advansys-esc.com", "Demo Finance & Billing Manager", "FINANCE"},
            new String[]{"pmo@advansys-esc.com", "Demo Delivery & PMO Lead", "PMO"},
            new String[]{"auditor@advansys-esc.com", "Demo Compliance Auditor", "AUDITOR"});

    private final AppUserRepository users;
    private final AppRoleRepository roles;
    private final PasswordEncoder encoder;
    private final AuditService audit;

    private final com.poms.repository.ProfileImageRepository images;
    private final LoginAttemptService attempts;
    @org.springframework.beans.factory.annotation.Autowired
    private com.poms.repository.PasskeyRepository passkeys;

    public UserService(AppUserRepository users, AppRoleRepository roles, PasswordEncoder encoder, AuditService audit,
                       com.poms.repository.ProfileImageRepository images, LoginAttemptService attempts) {
        this.users = users; this.roles = roles; this.encoder = encoder; this.audit = audit; this.images = images;
        this.attempts = attempts;
    }

    // ------------------------------------------------------------------ Spring Security lookup

    @Override
    @Transactional(readOnly = true)
    public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
        AppUser u = bySignInName(username).orElseThrow(() -> new UsernameNotFoundException(username));
        return User.withUsername(u.getUsername()).password(u.getPasswordHash())
                .authorities(authorities(u)).disabled(!u.isEnabled()).build();
    }

    /** Whoever signs in with this: their account name, the username they picked, or the e-mail on their account (when it is only theirs). */
    private Optional<AppUser> bySignInName(String typed) {
        String name = normalize(typed);
        Optional<AppUser> u = users.findByUsername(name).or(() -> users.findByLoginName(name));
        if (u.isPresent() || !name.contains("@")) return u;
        List<AppUser> sharing = users.findByEmailIgnoreCase(name);
        return sharing.size() == 1 ? Optional.of(sharing.get(0)) : Optional.empty();
    }

    /** The account name behind what was typed, so wrong passwords count together whichever name is used. */
    @Transactional(readOnly = true)
    public String accountName(String typed) { return bySignInName(typed).map(AppUser::getUsername).orElse(normalize(typed)); }

    /** Picks, changes or (empty) removes your own username. Your e-mail / account name keeps working. */
    @Transactional
    public void setOwnLoginName(String username, String wanted) {
        AppUser u = users.findByUsername(username).orElseThrow(() -> ApiException.notFound("User not found."));
        String name = normalize(wanted), before = u.getLoginName();
        if (name.isEmpty()) name = null;
        if (Objects.equals(before, name)) return;
        if (name != null) {
            if (!name.matches("[a-z0-9][a-z0-9._-]{2,29}"))
                throw ApiException.rule("Choose another username.", Map.of("loginName", "3 to 30 characters: letters, digits, dot, dash or underscore, starting with a letter or digit."));
            if (users.existsByUsername(name) || users.findByLoginName(name).isPresent())
                throw ApiException.conflict("Username already taken.", Map.of("loginName", name.equals(username) ? "You already sign in with this." : "Someone already uses this username."));
        }
        u.setLoginName(name);
        audit.record("USERNAME_CHANGED", "User", u.getId(), username, "username for signing in: " + (before == null ? "(none)" : before) + " → " + (name == null ? "(none)" : name));
    }

    /** ROLE_&lt;preset&gt; plus PERM_&lt;permission&gt; for every permission the user holds. */
    public static List<GrantedAuthority> authorities(AppUser u) {
        List<GrantedAuthority> out = new ArrayList<>();
        out.add(new SimpleGrantedAuthority("ROLE_" + u.getRole().name()));
        u.getPermissionSet().forEach(p -> out.add(new SimpleGrantedAuthority(p.authority())));
        return out;
    }

    // ------------------------------------------------------------------ current user

    @Transactional(readOnly = true)
    public MeResponse me(Authentication auth) {
        AppUser u = users.findByUsername(auth.getName()).orElse(null);
        if (u == null || !u.isEnabled()) return new MeResponse(false, null, List.of(), null);
        UserDto dto = dto(u);
        Long avatarId = images.idsOf(u.getId(), com.poms.domain.ProfileImage.Kind.AVATAR).stream().findFirst().orElse(null);
        // own permissions, plus those lent while acting for someone (the security filter added them to this request)
        java.util.Set<String> perms = new java.util.TreeSet<>(dto.permissions());
        auth.getAuthorities().forEach(g -> {
            String a = g.getAuthority();
            if (a.startsWith("PERM_")) try { perms.add(Permission.valueOf(a.substring(5)).name()); } catch (IllegalArgumentException ignored) { /* not a permission */ }
        });
        return new MeResponse(true, dto, new ArrayList<>(perms), avatarId);
    }

    @Transactional
    public void recordLogin(String username) {
        users.findByUsername(username).ifPresent(u -> {
            u.setLastLoginAt(Instant.now());
            audit.record("SIGNED_IN", "User", u.getId(), username, null);
        });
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
        audit.record("PASSWORD_CHANGED", "User", u.getId(), username, null);
    }

    /** Current permissions and enabled flag, re-read on every request so admin changes apply immediately. */
    @Transactional(readOnly = true)
    public AppUser findActive(String username) {
        return users.findByUsername(username).filter(AppUser::isEnabled).orElse(null);
    }

    // ------------------------------------------------------------------ administration

    @Transactional(readOnly = true)
    public Catalog catalog() {
        return new Catalog(
                Arrays.stream(UserRole.values()).map(r -> new RoleInfo(r.name(), r.label(),
                        r.defaults().stream().map(Enum::name).toList())).toList(),
                Arrays.stream(Permission.values()).map(UserService::info).toList(),
                listRoles());
    }

    /** A permission as the screens show it: label, description, kind and area. */
    public static PermissionInfo info(Permission p) {
        return new PermissionInfo(p.name(), p.label(), p.description(), p.kind().name(),
                p.visibleWith().stream().map(Enum::name).sorted().toList(), p.area() == null ? null : p.area().label(),
                p.needs().stream().map(Enum::name).sorted().toList());
    }

    @Transactional(readOnly = true)
    public List<UserDto> list() {
        return users.findAllByOrderByUsernameAsc().stream().map(UserService::dto).toList();
    }

    @Transactional
    public UserWithPassword create(CreateUserRequest req) {
        String username = normalize(req.username());
        if (users.existsByUsername(username) || users.findByLoginName(username).isPresent())
            throw ApiException.conflict("Username already taken.", Map.of("username", "A user called " + username + " already exists."));
        Resolved res = resolve(req.roleId(), req.role(), req.permissions());
        UserRole role = res.preset();
        Set<Permission> perms = res.permissions();
        String password = req.password() == null || req.password().isBlank() ? generatePassword() : req.password();
        checkStrength(password, username, "password");
        AppUser u = new AppUser(username, req.fullName().trim(), encoder.encode(password), role);
        u.setPermissionSet(perms, extras(req.extraPermissions(), res.appRole()));
        u.setAppRole(res.appRole());
        u.setTitle(cleanTitle(req.title()));
        u.setHrCode(blankToNull(req.hrCode()));
        u.setEmail(blankToNull(req.email()));
        users.save(u);
        attempts.clear(username); // wrong tries made before the account existed don't count against it
        audit.record("USER_CREATED", "User", u.getId(), username, dto(u).roleLabel() + "; permissions: " + names(perms)
                + (u.getExtraPermissionSet().isEmpty() ? "" : "; extra: " + labels(u.getExtraPermissionSet())));
        return new UserWithPassword(dto(u), password);
    }

    @Transactional
    public UserDto update(Long id, UpdateUserRequest req, String actingUser) {
        AppUser u = find(id);
        Resolved res = resolve(req.roleId(), req.role(), req.permissions());
        UserRole role = res.preset();
        Set<Permission> perms = res.permissions();
        boolean self = u.getUsername().equals(actingUser);
        if (self && (!req.enabled() || !perms.contains(Permission.ADMIN)))
            throw ApiException.rule("You can't disable your own account or remove your own Admin permission. Ask another administrator.");
        boolean losesAdmin = u.isEnabled() && u.has(Permission.ADMIN) && (!perms.contains(Permission.ADMIN) || !req.enabled());
        if (losesAdmin && activeAdmins() <= 1)
            throw ApiException.rule("This is the last active administrator. Give someone else the Admin RBAC permission first.");

        List<String> changes = new ArrayList<>();
        String oldLabel = dto(u).roleLabel();
        AppRole oldRole = u.getAppRole();
        u.setAppRole(res.appRole());
        u.setRole(role);
        String newLabel = dto(u).roleLabel();
        if (!Objects.equals(oldRole == null ? null : oldRole.getId(), res.appRole() == null ? null : res.appRole().getId()) || !oldLabel.equals(newLabel))
            changes.add("role " + oldLabel + " → " + newLabel);
        Set<Permission> before = u.getPermissionSet();
        // not sent (older callers): they keep their extras
        Set<Permission> extras = req.extraPermissions() == null && res.appRole() != null ? u.getExtraPermissionSet() : extras(req.extraPermissions(), res.appRole());
        u.setPermissionSet(perms, extras);
        Set<Permission> added = EnumSet.noneOf(Permission.class); added.addAll(u.getPermissionSet()); added.removeAll(before);
        Set<Permission> removed = EnumSet.noneOf(Permission.class); removed.addAll(before); removed.removeAll(u.getPermissionSet());
        if (!added.isEmpty()) changes.add("granted " + labels(added));
        if (!removed.isEmpty()) changes.add("revoked " + labels(removed));
        if (!added.isEmpty() && u.getExtraPermissionSet().stream().anyMatch(added::contains))
            changes.add("on top of their role: " + labels(u.getExtraPermissionSet()));
        if (req.title() != null && !Objects.equals(u.getTitle(), cleanTitle(req.title()))) {
            changes.add("title → " + Objects.requireNonNullElse(cleanTitle(req.title()), "(none)"));
            u.setTitle(cleanTitle(req.title()));
        }
        if (u.isEnabled() != req.enabled()) changes.add(req.enabled() ? "enabled" : "disabled");
        if (!u.getFullName().equals(req.fullName().trim())) changes.add("name → " + req.fullName().trim());
        if (req.hrCode() != null && !Objects.equals(u.getHrCode(), blankToNull(req.hrCode()))) {
            changes.add("HR code → " + Objects.requireNonNullElse(blankToNull(req.hrCode()), "(none)"));
            u.setHrCode(blankToNull(req.hrCode()));
        }
        if (req.email() != null && !Objects.equals(u.getEmail(), blankToNull(req.email()))) {
            changes.add("email → " + Objects.requireNonNullElse(blankToNull(req.email()), "(none)"));
            u.setEmail(blankToNull(req.email()));
        }

        u.setFullName(req.fullName().trim());
        u.setRole(role);
        u.setEnabled(req.enabled());
        audit.record(added.isEmpty() && removed.isEmpty() ? "USER_UPDATED" : "PERMISSIONS_CHANGED", "User", u.getId(),
                u.getUsername(), changes.isEmpty() ? "no changes" : String.join("; ", changes));
        return dto(u);
    }

    /** Every user with their title, for whoever sets titles (nothing about access or sign-in). */
    @Transactional(readOnly = true)
    public List<UserTitleDto> titles() {
        return users.findAllByOrderByUsernameAsc().stream().map(UserService::titleDto)
                .sorted(Comparator.comparing(UserTitleDto::fullName, String.CASE_INSENSITIVE_ORDER)).toList();
    }

    @Transactional
    public UserTitleDto setTitle(Long id, String title) { return setTitle(find(id), title); }

    @Transactional
    public UserTitleDto setOwnTitle(String username, String title) {
        return setTitle(users.findByUsername(username).orElseThrow(() -> ApiException.notFound("User not found.")), title);
    }

    private UserTitleDto setTitle(AppUser u, String title) {
        String before = u.getTitle(), now = cleanTitle(title);
        if (!Objects.equals(before, now)) {
            u.setTitle(now);
            audit.record("USER_TITLE_CHANGED", "User", u.getId(), u.getUsername(), "title " + (before == null ? "(none)" : before) + " → " + (now == null ? "(none)" : now));
        }
        return titleDto(u);
    }

    private static UserTitleDto titleDto(AppUser u) { return new UserTitleDto(u.getId(), u.getFullName(), dto(u).roleLabel(), u.getTitle(), u.isEnabled()); }
    private static String cleanTitle(String s) { return s == null || s.isBlank() ? null : s.trim().replaceAll("\\s+", " "); }

    /** Extras go on top of a role. Administration never does: it comes with the Administrator role only, which already has everything. */
    private static Set<Permission> extras(List<String> requested, AppRole role) {
        Set<Permission> out = permissions(requested == null ? List.of() : requested, UserRole.CUSTOM);
        if (out.contains(Permission.ADMIN) && (role == null || !role.isAdministrator()))
            throw ApiException.rule("Administration can't be given as an extra permission.", Map.of("extraPermissions", "Give them the Administrator role instead."));
        return role == null || role.isAdministrator() ? EnumSet.noneOf(Permission.class) : out;
    }

    @Transactional
    public UserWithPassword resetPassword(Long id) {
        AppUser u = find(id);
        String password = generatePassword();
        u.setPasswordHash(encoder.encode(password));
        u.setMustChangePassword(true);
        // the lock after too many wrong passwords would otherwise refuse the new temporary password too
        attempts.clear(u.getUsername());
        // a reset takes the account back: devices added before it must be added again
        long devices = passkeys.deleteByUserId(u.getId());
        audit.record("PASSWORD_RESET", "User", u.getId(), u.getUsername(), "temporary password issued" + (devices > 0 ? "; fingerprint sign-in removed from " + devices + " device(s)" : ""));
        return new UserWithPassword(dto(u), password);
    }

    @Transactional
    public void delete(Long id, String actingUser) {
        AppUser u = find(id);
        if (u.getUsername().equals(actingUser)) throw ApiException.rule("You can't delete your own account.");
        if (u.isEnabled() && u.has(Permission.ADMIN) && activeAdmins() <= 1)
            throw ApiException.rule("This is the last active administrator and can't be deleted.");
        users.delete(u);
        audit.record("USER_DELETED", "User", u.getId(), u.getUsername(), u.getRole().label());
    }

    /** First start on an empty database: create the initial administrator. Returns the password used. */
    @Transactional
    public String bootstrapAdmin(String username, String configuredPassword) {
        String password = configuredPassword == null || configuredPassword.isBlank() ? generatePassword() : configuredPassword;
        AppUser u = new AppUser(normalize(username), "Administrator", encoder.encode(password), UserRole.ADMIN);
        u.setMustChangePassword(true);
        u.setAppRole(roles.findFirstByPreset(UserRole.ADMIN).orElse(null));
        users.save(u);
        audit.record("USER_CREATED", "User", u.getId(), u.getUsername(), "initial administrator");
        return password;
    }

    /** Recovery (ADMIN_RESET): make sure this account exists, is enabled, has every permission and this password. */
    @Transactional
    public void recoverAdmin(String username, String password) {
        String name = normalize(username);
        AppUser u = users.findByUsername(name)
                .orElseGet(() -> users.save(new AppUser(name, "Administrator", encoder.encode(password), UserRole.ADMIN)));
        u.setPasswordHash(encoder.encode(password));
        u.setRole(UserRole.ADMIN);
        u.setPermissionSet(UserRole.ADMIN.defaults());
        u.setAppRole(roles.findFirstByPreset(UserRole.ADMIN).orElse(null));
        u.setEnabled(true);
        u.setMustChangePassword(true);
        if (u.getId() != null) passkeys.deleteByUserId(u.getId());
        audit.recordSystem("ADMIN_RECOVERED", "User", u.getId(), name, "access restored with ADMIN_RESET");
    }

    /** DEMO_LOGINS=true: create the demo accounts (random passwords; used through one-click demo sign-in). */
    @Transactional
    public void ensureDemoUsers() {
        for (String[] d : DEMO_USERS) {
            if (users.existsByUsername(d[0])) continue;
            UserRole role = UserRole.valueOf(d[2]);
            AppUser u = new AppUser(d[0], d[1], encoder.encode(generatePassword()), role);
            u.setMustChangePassword(false);
            u.setAppRole(roles.findFirstByPreset(role).orElse(null));
            users.save(u);
            audit.recordSystem("USER_CREATED", "User", u.getId(), d[0], "demo account (" + role.label() + ")");
        }
    }

    @Transactional(readOnly = true)
    public List<DemoAccount> demoAccounts() {
        List<DemoAccount> out = new ArrayList<>();
        for (String[] d : DEMO_USERS)
            users.findByUsername(d[0]).filter(AppUser::isEnabled)
                    .ifPresent(u -> out.add(new DemoAccount(u.getUsername(), u.getFullName(), dto(u).roleLabel())));
        return out;
    }

    public static boolean isDemoUser(String username) {
        return DEMO_USERS.stream().anyMatch(d -> d[0].equals(normalize(username)));
    }

    public long count() { return users.count(); }

    // ------------------------------------------------------------------ helpers

    private long activeAdmins() {
        return users.findAll().stream().filter(x -> x.isEnabled() && x.has(Permission.ADMIN)).count();
    }

    private AppUser find(Long id) {
        return users.findById(id).orElseThrow(() -> ApiException.notFound("User " + id + " not found."));
    }

    private static UserRole role(String role) {
        try {
            return UserRole.valueOf(role.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw ApiException.rule("Unknown role.", Map.of("role", "Choose one of the listed roles."));
        }
    }

    private static Set<Permission> permissions(List<String> requested, UserRole role) {
        if (requested == null) return role.defaults();
        Set<Permission> out = EnumSet.noneOf(Permission.class);
        for (String p : requested) {
            try {
                out.add(Permission.valueOf(p.trim().toUpperCase(Locale.ROOT)));
            } catch (IllegalArgumentException e) {
                throw ApiException.rule("Unknown permission.", Map.of("permissions", "Unknown permission: " + p));
            }
        }
        return out;
    }

    private static String names(Set<Permission> s) { return s.isEmpty() ? "none" : labels(s); }
    private static String labels(Set<Permission> s) { return String.join(", ", s.stream().map(Permission::label).toList()); }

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
        String digits = "23456789", letters = "abcdefghijkmnpqrstuvwxyz";
        sb.setCharAt(RANDOM.nextInt(7), digits.charAt(RANDOM.nextInt(digits.length())));
        sb.setCharAt(7 + RANDOM.nextInt(7), letters.charAt(RANDOM.nextInt(letters.length())));
        return sb.toString();
    }

    static UserDto dto(AppUser u) {
        AppRole r = u.getAppRole();
        return new UserDto(u.getId(), u.getUsername(), u.getFullName(), u.getRole().name(),
                r != null ? r.getName() : u.getRole().label(),
                u.getPermissionSet().stream().map(Enum::name).toList(), u.isEnabled(),
                u.isMustChangePassword(), u.getLastLoginAt(), u.getCreatedAt(), r == null ? null : r.getId(),
                u.getHrCode(), u.getEmail(), u.getTitle(), u.getExtraPermissionSet().stream().map(Enum::name).toList(), u.getLoginName());
    }

    // ------------------------------------------------------------------ roles

    @Transactional(readOnly = true)
    public List<RoleDto> listRoles() {
        Map<Long, Long> counts = new HashMap<>();
        Map<Long, List<String>> withExtras = new HashMap<>();
        for (AppUser u : users.findAllByOrderByUsernameAsc()) {
            if (u.getAppRole() == null) continue;
            counts.merge(u.getAppRole().getId(), 1L, Long::sum);
            if (!u.getExtraPermissionSet().isEmpty()) withExtras.computeIfAbsent(u.getAppRole().getId(), k -> new ArrayList<>()).add(u.getFullName());
        }
        return roles.findAllByOrderByIdAsc().stream().map(r -> roleDto(r, counts.getOrDefault(r.getId(), 0L), withExtras.getOrDefault(r.getId(), List.of()))).toList();
    }

    @Transactional
    public RoleDto createRole(RoleRequest req) {
        String name = req.name().trim().replaceAll("\\s+", " ");
        if (roles.existsByNameIgnoreCase(name))
            throw ApiException.conflict("Role already exists.", Map.of("name", "A role called " + name + " already exists."));
        Set<Permission> perms = permissions(req.permissions() == null ? List.of() : req.permissions(), UserRole.CUSTOM);
        AppRole r = roles.save(new AppRole(name, blankToNull(req.description()), perms));
        audit.record("ROLE_CREATED", "Role", r.getId(), name, names(perms));
        return roleDto(r, 0, List.of());
    }

    /** Rename / re-describe a role and change its permissions; everyone with the role gets the new permissions at once. */
    @Transactional
    public RoleDto updateRole(Long id, RoleRequest req, String actingUser) {
        AppRole r = findRole(id);
        String name = req.name().trim().replaceAll("\\s+", " ");
        roles.findByNameIgnoreCase(name).filter(x -> !x.getId().equals(id)).ifPresent(x -> {
            throw ApiException.conflict("Role already exists.", Map.of("name", "A role called " + name + " already exists."));
        });
        Set<Permission> perms = r.isAdministrator() ? EnumSet.allOf(Permission.class)
                : permissions(req.permissions() == null ? List.of() : req.permissions(), UserRole.CUSTOM);
        List<AppUser> members = users.findAll().stream().filter(u -> u.getAppRole() != null && u.getAppRole().getId().equals(id)).toList();
        if (!perms.contains(Permission.ADMIN)) {
            if (members.stream().anyMatch(u -> u.getUsername().equals(actingUser)))
                throw ApiException.rule("You have this role: removing Administration from it would lock you out. Ask another administrator.");
            long adminsLeft = users.findAll().stream().filter(u -> u.isEnabled() && u.has(Permission.ADMIN) && !members.contains(u)).count();
            if (adminsLeft == 0)
                throw ApiException.rule("Removing Administration from this role would leave no active administrator.");
        }
        Set<Permission> before = r.getPermissionSet();
        List<String> changes = new ArrayList<>();
        if (!r.getName().equals(name)) changes.add("renamed " + r.getName() + " → " + name);
        Set<Permission> added = EnumSet.noneOf(Permission.class); added.addAll(perms); added.removeAll(before);
        Set<Permission> removed = EnumSet.noneOf(Permission.class); removed.addAll(before); removed.removeAll(perms);
        if (!added.isEmpty()) changes.add("granted " + labels(added));
        if (!removed.isEmpty()) changes.add("revoked " + labels(removed));
        r.setName(name);
        r.setDescription(blankToNull(req.description()));
        r.setPermissionSet(perms);
        for (AppUser u : members) u.setPermissionSet(perms, u.getExtraPermissionSet());   // what one person was given on top stays
        audit.record("ROLE_UPDATED", "Role", r.getId(), name, (changes.isEmpty() ? "no permission changes" : String.join("; ", changes))
                + (members.isEmpty() ? "" : "; applied to " + members.size() + " user(s)"));
        return roleDto(r, members.size(), members.stream().filter(u -> !u.getExtraPermissionSet().isEmpty()).map(AppUser::getFullName).toList());
    }

    @Transactional
    public void deleteRole(Long id) {
        AppRole r = findRole(id);
        if (r.isAdministrator()) throw ApiException.rule("The Administrator role can't be deleted.");
        long assigned = users.findAll().stream().filter(u -> u.getAppRole() != null && u.getAppRole().getId().equals(id)).count();
        if (assigned > 0)
            throw ApiException.rule(assigned + " user(s) have the role " + r.getName() + ". Give them another role first.");
        roles.delete(r);
        audit.record("ROLE_DELETED", "Role", id, r.getName(), names(r.getPermissionSet()));
    }

    /** Deactivate or reactivate an account (deactivated users are signed out on their next click). */
    @Transactional
    public UserDto setEnabled(Long id, boolean enabled, String actingUser) {
        AppUser u = find(id);
        if (u.isEnabled() == enabled) return dto(u);
        if (!enabled) {
            if (u.getUsername().equals(actingUser)) throw ApiException.rule("You can't deactivate your own account.");
            if (u.has(Permission.ADMIN) && activeAdmins() <= 1) throw ApiException.rule("This is the last active administrator.");
        }
        u.setEnabled(enabled);
        audit.record(enabled ? "USER_ENABLED" : "USER_DISABLED", "User", u.getId(), u.getUsername(), enabled ? "account reactivated" : "account deactivated");
        return dto(u);
    }

    private AppRole findRole(Long id) {
        return roles.findById(id).orElseThrow(() -> ApiException.rule("Role not found.", Map.of("roleId", "That role no longer exists.")));
    }

    private static RoleDto roleDto(AppRole r, long members, List<String> withExtras) {
        return new RoleDto(r.getId(), r.getName(), r.getDescription(), r.getPermissionSet().stream().map(Enum::name).toList(),
                r.isBuiltIn(), r.isAdministrator(), members, r.getCreatedAt(), withExtras);
    }

    private static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    /**
     * Resolves what a create/update request asks for: a role (roleId -> its permissions) or a preset plus
     * hand-picked permissions. A preset whose permissions match its built-in role is linked to that role.
     */
    private record Resolved(AppRole appRole, UserRole preset, Set<Permission> permissions) {}

    private Resolved resolve(Long roleId, String preset, List<String> requested) {
        if (roleId != null) {
            AppRole r = findRole(roleId);
            return new Resolved(r, r.getPreset() != null ? r.getPreset() : UserRole.CUSTOM, r.getPermissionSet());
        }
        if (preset == null || preset.isBlank()) throw ApiException.rule("Choose a role.", Map.of("roleId", "Choose a role."));
        UserRole p = role(preset);
        Set<Permission> perms = permissions(requested, p);
        AppRole linked = p == UserRole.CUSTOM ? null
                : roles.findFirstByPreset(p).filter(r -> r.getPermissionSet().equals(perms)).orElse(null);
        return new Resolved(linked, linked == null && requested != null && !perms.equals(p.defaults()) ? UserRole.CUSTOM : p, perms);
    }
}
