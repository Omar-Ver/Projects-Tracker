package com.poms.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.service.UserService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;

/**
 * Runs on every API call of a signed-in user:
 * <ul>
 *   <li>a user who was disabled or deleted is signed out immediately;</li>
 *   <li>a role change made by an administrator applies on the next click (no re-login needed);</li>
 *   <li>a user with a temporary password can only change it until they do;</li>
 *   <li>while acting for someone under a delegation, the permissions lent are added and the request is marked as on
 *       their behalf (for the audit log); once it ends, they are gone on the next click.</li>
 * </ul>
 * Not a Spring bean on purpose (it is added to the security chain only, not to the servlet container).
 */
class ActiveUserFilter extends OncePerRequestFilter {

    private final UserService users;
    private final SecurityContextRepository contexts;
    private final ObjectMapper json;
    private final com.poms.service.DelegationService delegations;

    ActiveUserFilter(UserService users, SecurityContextRepository contexts, ObjectMapper json, com.poms.service.DelegationService delegations) {
        this.users = users; this.contexts = contexts; this.json = json; this.delegations = delegations;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || auth instanceof AnonymousAuthenticationToken || !auth.isAuthenticated()) {
            chain.doFilter(request, response);
            return;
        }
        AppUser user = users.findActive(auth.getName());
        if (user == null) {
            HttpSession session = request.getSession(false);
            if (session != null) session.invalidate();
            SecurityContextHolder.clearContext();
            SecurityConfig.write(json, response, 401, "Unauthorized", "Your account has been disabled or removed. Contact an administrator.");
            return;
        }
        var current = new java.util.ArrayList<>(UserService.authorities(user));
        HttpSession own = request.getSession(false);
        Object actingFor = own == null ? null : own.getAttribute(com.poms.service.DelegationService.ACTING_FOR);
        if (actingFor instanceof Long id) {
            var acting = delegations.acting(id, user.getUsername());
            if (acting == null) own.removeAttribute(com.poms.service.DelegationService.ACTING_FOR);   // ended: back to their own
            else {
                for (var p : acting.permissions())
                    if (current.stream().noneMatch(g -> g.getAuthority().equals(p.authority()))) current.add(new SimpleGrantedAuthority(p.authority()));
                request.setAttribute(com.poms.service.AuditService.ON_BEHALF_OF, acting.delegatorUsername());
            }
        }
        java.util.Set<String> now = new java.util.HashSet<>();
        current.forEach(g -> now.add(g.getAuthority()));
        java.util.Set<String> held = new java.util.HashSet<>();
        auth.getAuthorities().forEach(g -> held.add(g.getAuthority()));
        if (!now.equals(held)) {
            // permissions were changed by an administrator: apply them from this request on
            UsernamePasswordAuthenticationToken updated = UsernamePasswordAuthenticationToken.authenticated(
                    auth.getPrincipal(), null, current);
            SecurityContext ctx = SecurityContextHolder.createEmptyContext();
            ctx.setAuthentication(updated);
            SecurityContextHolder.setContext(ctx);
            contexts.saveContext(ctx, request, response);
        }
        if (user.isMustChangePassword() && !allowedWithTemporaryPassword(request)) {
            SecurityConfig.write(json, response, 403, "Forbidden", "Please change your temporary password before continuing.");
            return;
        }
        chain.doFilter(request, response);
    }

    private static boolean allowedWithTemporaryPassword(HttpServletRequest r) {
        String uri = r.getRequestURI();
        boolean get = "GET".equalsIgnoreCase(r.getMethod());
        return uri.startsWith("/api/auth/") || uri.equals("/api/settings/public") || uri.equals("/api/users/catalog")
                || (get && (uri.equals("/api/settings") || uri.equals("/api/system/date")));
    }
}
