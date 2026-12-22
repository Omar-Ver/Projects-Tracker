package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.AppUser;
import com.poms.domain.Passkey;
import com.poms.repository.AppUserRepository;
import com.poms.repository.PasskeyRepository;
import com.poms.security.LoginAttemptService;
import com.poms.security.WebAuthn;
import com.poms.web.dto.AuthDtos.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.io.Serializable;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Signing in with the device's fingerprint reader (Windows Hello, Touch ID). Added from the user's own profile after
 * giving their password; each device has its own key. The fingerprint itself stays on the device.
 */
@Service
public class PasskeyService {

    private static final int MOST = 10;
    private static final Duration VALID = Duration.ofMinutes(5);
    private static final String ADDING = "poms.passkey.adding", SIGNING_IN = "poms.passkey.signingIn";
    private static final SecureRandom RANDOM = new SecureRandom();

    /** Kept in the session until used once or too old. */
    private record Challenge(String value, String rpId, Instant until) implements Serializable {}

    private final PasskeyRepository passkeys;
    private final AppUserRepository users;
    private final PasswordEncoder encoder;
    private final LoginAttemptService attempts;
    private final AuditService audit;
    private final SettingsService settings;

    public PasskeyService(PasskeyRepository passkeys, AppUserRepository users, PasswordEncoder encoder, LoginAttemptService attempts,
                          AuditService audit, SettingsService settings) {
        this.passkeys = passkeys; this.users = users; this.encoder = encoder; this.attempts = attempts; this.audit = audit; this.settings = settings;
    }

    // ------------------------------------------------------------------ on the user's own profile

    @Transactional(readOnly = true)
    public List<PasskeyDto> list(String username) {
        return passkeys.findByUserIdOrderByCreatedAtAsc(user(username).getId()).stream().map(PasskeyService::dto).toList();
    }

    /** Their password first: a computer left unlocked must not be enough to add someone else's finger. */
    @Transactional(readOnly = true)
    public PasskeyOptions startAdding(String username, String password, HttpServletRequest request) {
        AppUser u = user(username);
        attempts.checkNotLocked(username);
        if (password == null || !encoder.matches(password, u.getPasswordHash())) {
            attempts.failed(username);
            throw ApiException.rule("Password is wrong.", Map.of("password", "This isn't your current password."));
        }
        attempts.succeeded(username);
        List<Passkey> mine = passkeys.findByUserIdOrderByCreatedAtAsc(u.getId());
        if (mine.size() >= MOST) throw ApiException.rule("You already have " + MOST + " devices. Remove one to add another.");
        Challenge c = challenge(request.getSession(true), ADDING, request);
        return new PasskeyOptions(c.value(), c.rpId(), settings.get().companyName(),
                WebAuthn.encode(("poms-user-" + u.getId()).getBytes(StandardCharsets.UTF_8)), u.getUsername(), u.getFullName(),
                mine.stream().filter(p -> p.getRpId().equals(c.rpId())).map(Passkey::getCredentialId).toList());
    }

    @Transactional
    public PasskeyDto add(String username, PasskeyRegistration req, HttpServletRequest request) {
        AppUser u = user(username);
        Challenge c = take(request, ADDING);
        WebAuthn.NewKey key;
        try {
            key = WebAuthn.register(req.clientData(), req.authenticatorData(), req.publicKey(), req.algorithm(), c.value(), site(c, request));
        } catch (WebAuthn.Invalid e) {
            throw ApiException.rule("This device's fingerprint could not be added. Please try again.");
        }
        if (passkeys.findByCredentialId(key.credentialId()).isPresent()) throw ApiException.rule("This device is already added.");
        String label = req.label() == null || req.label().isBlank() ? "This device" : req.label().trim();
        Passkey saved = passkeys.save(new Passkey(u.getId(), key.credentialId(), req.publicKey(), req.algorithm(), c.rpId(), key.signCount(), label));
        audit.record("FINGERPRINT_ADDED", "User", u.getId(), username, label);
        return dto(saved);
    }

    @Transactional
    public void remove(String username, Long id) {
        AppUser u = user(username);
        Passkey p = passkeys.findByIdAndUserId(id, u.getId()).orElseThrow(() -> ApiException.notFound("Device not found."));
        passkeys.delete(p);
        audit.record("FINGERPRINT_REMOVED", "User", u.getId(), username, p.getLabel());
    }

    // ------------------------------------------------------------------ on the sign-in page

    public PasskeyLoginOptions startSignIn(HttpServletRequest request) {
        HttpSession s = request.getSession(true);
        var auth = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        // nobody is signed in yet: don't keep it for hours (signing in always starts a new session)
        if (auth == null || auth instanceof org.springframework.security.authentication.AnonymousAuthenticationToken) s.setMaxInactiveInterval((int) VALID.toSeconds());
        Challenge c = challenge(s, SIGNING_IN, request);
        return new PasskeyLoginOptions(c.value(), c.rpId());
    }

    /** The account name the fingerprint belongs to. */
    @Transactional
    public String signIn(PasskeyAssertion req, HttpServletRequest request) {
        Challenge c = take(request, SIGNING_IN);
        Passkey p = passkeys.findByCredentialId(req.id()).filter(x -> x.getRpId().equals(c.rpId()))
                .orElseThrow(() -> refused("This device is no longer set up for fingerprint sign-in. Sign in with your password, then add it again in your profile."));
        AppUser u = users.findById(p.getUserId()).orElseThrow(() -> refused("This account no longer exists."));
        try {
            p.used(WebAuthn.verify(req.clientData(), req.authenticatorData(), req.signature(), p.getPublicKey(), p.getAlgorithm(), p.getSignCount(), c.value(), site(c, request)));
        } catch (WebAuthn.Invalid e) {
            throw refused("Fingerprint sign-in didn't work. Try again, or use your password.");
        }
        return u.getUsername();
    }

    /** Whose device this is, for the audit log. */
    @Transactional(readOnly = true)
    public java.util.Optional<String> owner(String credentialId) {
        return passkeys.findByCredentialId(credentialId).flatMap(p -> users.findById(p.getUserId())).map(AppUser::getUsername);
    }

    private static ApiException refused(String message) { return new ApiException(HttpStatus.UNAUTHORIZED, message, null); }

    // ------------------------------------------------------------------ challenges

    private static Challenge challenge(HttpSession session, String key, HttpServletRequest request) {
        byte[] b = new byte[32];
        RANDOM.nextBytes(b);
        Challenge c = new Challenge(WebAuthn.encode(b), request.getServerName().toLowerCase(java.util.Locale.ROOT), Instant.now().plus(VALID));
        session.setAttribute(key, c);
        return c;
    }

    private static Challenge take(HttpServletRequest request, String key) {
        HttpSession s = request.getSession(false);
        Object c = s == null ? null : s.getAttribute(key);
        if (s != null) s.removeAttribute(key);
        if (c instanceof Challenge x && Instant.now().isBefore(x.until())) return x;
        throw ApiException.rule("That took too long. Please try again.");
    }

    private static WebAuthn.Site site(Challenge c, HttpServletRequest request) { return new WebAuthn.Site(c.rpId(), request.getHeader("Host")); }

    private AppUser user(String username) { return users.findByUsername(username).orElseThrow(() -> ApiException.notFound("User not found.")); }

    private static PasskeyDto dto(Passkey p) { return new PasskeyDto(p.getId(), p.getLabel(), p.getCreatedAt(), p.getLastUsedAt()); }
}
