package com.poms.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.service.SettingsService;
import com.poms.service.UserService;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.ProviderManager;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfException;

import java.io.IOException;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Session-cookie sign-in for the single-page app.
 * <ul>
 *   <li>Everything under /api requires a signed-in user, except sign-in itself and the public branding.</li>
 *   <li>VIEWER: read-only. MANAGER: create and edit. ADMIN: settings, users, system date.
 *       DELETE requests: ADMIN, or MANAGER when Settings allows managers to delete.</li>
 *   <li>CSRF protection uses the standard XSRF-TOKEN cookie / X-XSRF-TOKEN header pair.</li>
 *   <li>Errors are JSON (401 = sign in, 403 = not allowed), never a redirect to a login page.</li>
 * </ul>
 */
@Configuration
public class SecurityConfig {

    @Bean
    public SecurityContextRepository securityContextRepository() {
        return new HttpSessionSecurityContextRepository();
    }

    @Bean
    @SuppressWarnings("deprecation")
    public AuthenticationManager authenticationManager(UserService users, PasswordEncoder encoder) {
        DaoAuthenticationProvider provider = new DaoAuthenticationProvider();
        provider.setUserDetailsService(users);
        provider.setPasswordEncoder(encoder);
        return new ProviderManager(provider);
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http, SettingsService settings, UserService users,
                                           SecurityContextRepository contextRepository, ObjectMapper json) throws Exception {
        ActiveUserFilter activeUserFilter = new ActiveUserFilter(users, contextRepository, json);
        http
            .cors(Customizer.withDefaults())
            .csrf(csrf -> csrf
                    .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                    .csrfTokenRequestHandler(new SpaCsrfTokenRequestHandler())
                    .ignoringRequestMatchers("/api/auth/login", "/h2-console/**"))
            .securityContext(sc -> sc.securityContextRepository(contextRepository))
            .formLogin(AbstractHttpConfigurer::disable)
            .httpBasic(AbstractHttpConfigurer::disable)
            .logout(AbstractHttpConfigurer::disable)
            .headers(h -> h
                    .frameOptions(f -> f.sameOrigin())
                    .referrerPolicy(r -> r.policy(org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy.SAME_ORIGIN)))
            .authorizeHttpRequests(a -> a
                    .requestMatchers("/api/auth/login", "/api/auth/me", "/api/settings/public").permitAll()
                    .requestMatchers("/actuator/health", "/actuator/health/**", "/actuator/info").permitAll()
                    .requestMatchers("/api/auth/**").authenticated()
                    .requestMatchers(HttpMethod.GET, "/api/system/**").authenticated()
                    .requestMatchers("/api/users/**", "/api/audit/**", "/api/system/**").hasRole("ADMIN")
                    .requestMatchers(HttpMethod.PUT, "/api/settings").hasRole("ADMIN")
                    .requestMatchers(HttpMethod.DELETE, "/api/**").access((auth, ctx) ->
                            new AuthorizationDecision(hasRole(auth.get(), "ADMIN")
                                    || (hasRole(auth.get(), "MANAGER") && settings.managersCanDelete())))
                    .requestMatchers(HttpMethod.GET, "/api/**").authenticated()
                    .requestMatchers("/api/**").hasAnyRole("ADMIN", "MANAGER")
                    .requestMatchers("/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**").authenticated()
                    .requestMatchers("/h2-console/**").hasRole("ADMIN")
                    .anyRequest().permitAll())
            .exceptionHandling(e -> e
                    .authenticationEntryPoint((req, res, ex) ->
                            write(json, res, 401, "Unauthorized", "Please sign in to continue."))
                    .accessDeniedHandler((req, res, ex) -> write(json, res, 403, "Forbidden",
                            ex instanceof CsrfException
                                    ? "Your security token has expired. Refresh the page and try again."
                                    : "You don't have permission to do this. Ask an administrator if you need access.")))
            .addFilterBefore(activeUserFilter, AuthorizationFilter.class);
        return http.build();
    }

    static boolean hasRole(Authentication a, String role) {
        return a != null && a.getAuthorities().stream().map(GrantedAuthority::getAuthority).anyMatch(("ROLE_" + role)::equals);
    }

    static void write(ObjectMapper json, HttpServletResponse res, int status, String error, String message) throws IOException {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("timestamp", Instant.now().toString());
        body.put("status", status);
        body.put("error", error);
        body.put("message", message);
        body.put("fieldErrors", Map.of());
        res.setStatus(status);
        res.setContentType("application/json");
        res.setCharacterEncoding("UTF-8");
        json.writeValue(res.getOutputStream(), body);
    }
}
