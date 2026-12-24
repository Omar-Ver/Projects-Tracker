package com.poms.web;

import com.poms.common.ApiException;
import com.poms.security.LoginAttemptService;
import com.poms.service.AuditService;
import com.poms.service.UserService;
import com.poms.web.dto.AuthDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.logout.SecurityContextLogoutHandler;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.bind.annotation.*;

import com.poms.config.AppProperties;

import java.util.List;

@RestController
@RequestMapping("/api/auth")
@Tag(name = "Sign-in", description = "Session sign-in, sign-out, current user and password change")
public class AuthController {

    private final AuthenticationManager authManager;
    private final SecurityContextRepository contexts;
    private final UserService users;
    private final LoginAttemptService attempts;
    private final AuditService audit;
    private final AppProperties props;
    private final com.poms.service.PasskeyService passkeys;

    public AuthController(AuthenticationManager authManager, SecurityContextRepository contexts, UserService users,
                          LoginAttemptService attempts, AuditService audit, AppProperties props,
                          com.poms.service.PasskeyService passkeys) {
        this.passkeys = passkeys;
        this.authManager = authManager; this.contexts = contexts; this.users = users;
        this.attempts = attempts; this.audit = audit; this.props = props;
    }

    @PostMapping("/login")
    @Operation(summary = "Sign in; starts a session (cookie)")
    public MeResponse login(@Valid @RequestBody LoginRequest req, HttpServletRequest request, HttpServletResponse response) {
        String username = users.accountName(req.username());   // whichever of their names was typed
        attempts.checkNotLocked(username);
        Authentication auth;
        try {
            auth = authManager.authenticate(UsernamePasswordAuthenticationToken.unauthenticated(username, req.password()));
        } catch (DisabledException e) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "This account is disabled. Contact an administrator.", null);
        } catch (AuthenticationException e) {
            attempts.failed(username);
            audit.record("SIGN_IN_FAILED", "User", username, "wrong username or password");
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Wrong username or password.", null);
        }
        attempts.succeeded(username);
        return startSession(auth, request, response);
    }

    @PostMapping("/login/passkey/options")
    @Operation(summary = "Start signing in with the device's fingerprint")
    public PasskeyLoginOptions startPasskey(HttpServletRequest request) { return passkeys.startSignIn(request); }

    @PostMapping("/login/passkey")
    @Operation(summary = "Sign in with the device's fingerprint; starts a session (cookie)")
    public MeResponse passkeyLogin(@Valid @RequestBody PasskeyAssertion req, HttpServletRequest request, HttpServletResponse response) {
        String username;
        try {
            username = passkeys.signIn(req, request);
        } catch (ApiException e) {
            passkeys.owner(req.id()).ifPresent(name -> audit.record("SIGN_IN_FAILED", "User", name, "fingerprint refused"));
            throw e;
        }
        var details = users.loadUserByUsername(username);
        if (!details.isEnabled()) throw new ApiException(HttpStatus.UNAUTHORIZED, "This account is disabled. Contact an administrator.", null);
        return startSession(UsernamePasswordAuthenticationToken.authenticated(details, null, details.getAuthorities()), request, response);
    }

    /** Demo accounts offered on the login page; empty unless DEMO_LOGINS=true. */
    @GetMapping("/demo-accounts")
    public List<DemoAccount> demoAccounts() {
        return props.demoLogins() ? users.demoAccounts() : List.of();
    }

    /** One-click sign-in for demo accounts. Only works when DEMO_LOGINS=true - never enable it in production. */
    @PostMapping("/demo-login")
    @Operation(summary = "One-click sign-in as a demo account (only when DEMO_LOGINS=true)")
    public MeResponse demoLogin(@Valid @RequestBody DemoLoginRequest req, HttpServletRequest request, HttpServletResponse response) {
        if (!props.demoLogins() || !UserService.isDemoUser(req.username()))
            throw ApiException.notFound("Demo sign-in is not available.");
        var details = users.loadUserByUsername(req.username());
        if (!details.isEnabled()) throw new ApiException(HttpStatus.UNAUTHORIZED, "This account is disabled.", null);
        Authentication auth = UsernamePasswordAuthenticationToken.authenticated(details, null, details.getAuthorities());
        return startSession(auth, request, response);
    }

    private MeResponse startSession(Authentication auth, HttpServletRequest request, HttpServletResponse response) {
        // Fresh session on sign-in (prevents session fixation).
        HttpSession old = request.getSession(false);
        if (old != null) old.invalidate();
        request.getSession(true);
        SecurityContext ctx = SecurityContextHolder.createEmptyContext();
        ctx.setAuthentication(auth);
        SecurityContextHolder.setContext(ctx);
        contexts.saveContext(ctx, request, response);

        users.recordLogin(auth.getName());
        return users.me(auth);
    }

    @org.springframework.beans.factory.annotation.Autowired
    private com.poms.service.ClockService clock;

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(HttpServletRequest request, HttpServletResponse response, Authentication auth) {
        if (auth != null) clock.reset(auth.getName());   // a simulated date ends with the sign-in
        new SecurityContextLogoutHandler().logout(request, response, auth);
    }

    @GetMapping("/me")
    @Operation(summary = "The signed-in user and what they may do ({authenticated:false} when signed out)")
    public MeResponse me(Authentication auth) {
        if (auth == null || auth instanceof AnonymousAuthenticationToken || !auth.isAuthenticated())
            return new MeResponse(false, null, null, null);
        return users.me(auth);
    }

    @PostMapping("/change-password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void changePassword(@Valid @RequestBody ChangePasswordRequest req, Authentication auth) {
        users.changeOwnPassword(auth.getName(), req);
    }
}
