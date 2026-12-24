package com.poms.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.Permission;
import com.poms.service.AuditService;
import com.poms.service.ClockService;
import com.poms.service.LifecycleService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.dao.PessimisticLockingFailureException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.time.LocalDate;
import java.util.List;

/**
 * Someone who moved the date in the top bar sees the app as it will be on that day; nobody else does. Whatever they look at
 * is worked out for that day and forgotten again ({@link LifecycleService#asOf}), so nothing shared may be saved meanwhile.
 * Runs after Spring Security: who may do what is always decided on the real day.
 */
@Component
@Order(Ordered.LOWEST_PRECEDENCE)
public class SimulatedDateFilter extends OncePerRequestFilter {

    /** The user's own things, which no date changes: saved as always. */
    private static final List<String> OWN = List.of("/api/auth/", "/api/system/", "/api/me/acting-for", "/api/me/username", "/api/me/title",
            "/api/me/passkeys", "/api/me/images", "/api/me/festive", "/api/saved-filters", "/api/talent/tables");
    /** Sent like a change, but they only read; and "seen", "remind me later" of the simulated day, which are forgotten with it. */
    private static final List<String> READS = List.of("/api/exports/", "/api/reports/", "/api/actions/", "/api/po-end/plan", "/api/resumes/parse",
            "/api/purchase-orders/parse-file", "/api/talent/read-cv", "/api/talent/farewells/seen", "/api/import/people/columns");

    private final ClockService clock;
    private final LifecycleService lifecycle;
    private final ObjectMapper json;

    public SimulatedDateFilter(ClockService clock, LifecycleService lifecycle, ObjectMapper json) {
        this.clock = clock; this.lifecycle = lifecycle; this.json = json;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) { return !request.getRequestURI().startsWith("/api/"); }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        String user = AuditService.currentUser(), uri = request.getRequestURI();
        LocalDate date = clock.simulatedBy(user);
        if (date != null && !maySimulate()) { clock.reset(user); date = null; }   // the permission was taken away
        boolean read = List.of("GET", "HEAD", "OPTIONS").contains(request.getMethod());
        boolean picture = read && (uri.endsWith("/picture") || uri.endsWith("/logo") || uri.startsWith("/api/me/images"));   // the same on any day
        if (date == null || picture || uri.startsWith("/api/system/") || uri.startsWith("/api/auth/") || !read && OWN.stream().anyMatch(uri::startsWith)) {
            chain.doFilter(request, response);
            return;
        }
        if (!read && !uri.endsWith("/email-preview") && READS.stream().noneMatch(uri::startsWith)) {
            SecurityConfig.write(json, response, 422, "Unprocessable Entity",
                    "You are looking at a simulated date, so nothing can be saved. Go back to today in the top bar first.");
            return;
        }
        lifecycle.ensureCurrent();   // the real day first, for everyone
        try {
            lifecycle.asOf(date, r -> {
                try { chain.doFilter(request, response); } catch (IOException | ServletException e) { throw new Passed(e); }
                return null;
            });
        } catch (Passed e) {
            if (e.getCause() instanceof IOException io) throw io;
            throw (ServletException) e.getCause();
        } catch (PessimisticLockingFailureException e) {
            if (!response.isCommitted()) SecurityConfig.write(json, response, 503, "Service Unavailable", "The simulated date is busy. Please try again.");
        }
    }

    private static boolean maySimulate() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.getAuthorities().stream().map(Object::toString)
                .anyMatch(a -> a.equals(Permission.ADMIN.authority()) || a.equals(Permission.SIMULATE_DATE.authority()));
    }

    /** Carries the web layer's own exceptions through the transaction. */
    private static class Passed extends RuntimeException {
        Passed(Exception e) { super(e); }
    }
}
