package com.poms.security;

import com.poms.domain.Permission;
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
    public SecurityFilterChain filterChain(HttpSecurity http, UserService users, SecurityContextRepository contextRepository,
                                           ObjectMapper json, com.poms.service.DelegationService delegations) throws Exception {
        ActiveUserFilter activeUserFilter = new ActiveUserFilter(users, contextRepository, json, delegations);
        http
            .cors(Customizer.withDefaults())
            .csrf(csrf -> csrf
                    .csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse())
                    .csrfTokenRequestHandler(new SpaCsrfTokenRequestHandler())
                    .ignoringRequestMatchers("/api/auth/login", "/api/auth/login/passkey", "/api/auth/login/passkey/options", "/api/auth/demo-login", "/h2-console/**"))
            .securityContext(sc -> sc.securityContextRepository(contextRepository))
            .formLogin(AbstractHttpConfigurer::disable)
            .httpBasic(AbstractHttpConfigurer::disable)
            .logout(AbstractHttpConfigurer::disable)
            .headers(h -> h
                    .frameOptions(f -> f.sameOrigin())
                    // no other site may show the app in a frame, change where its links lead, or receive its forms.
                    // Scripts, fonts and files are not limited here: that needs its own testing (inline theme script, workers)
                    .contentSecurityPolicy(c -> c.policyDirectives("frame-ancestors 'self'; base-uri 'self'; form-action 'self'"))
                    .referrerPolicy(r -> r.policy(org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy.SAME_ORIGIN)))
            .authorizeHttpRequests(a -> a
                    .requestMatchers("/api/auth/login", "/api/auth/login/passkey", "/api/auth/login/passkey/options", "/api/auth/me", "/api/auth/demo-accounts", "/api/auth/demo-login",
                            "/api/settings/public").permitAll()
                    .requestMatchers("/actuator/health", "/actuator/health/**", "/actuator/info").permitAll()
                    .requestMatchers("/api/auth/**").authenticated()
                    // personal saved filters: any signed-in user, own records only (checked in the controller)
                    .requestMatchers("/api/saved-filters", "/api/saved-filters/**").authenticated()
                    // your own profile and pictures: any signed-in user, only their own (there is no "someone else's")
                    .requestMatchers("/api/me/title").hasAnyAuthority("PERM_OWN_TITLE", "PERM_USER_TITLES", "PERM_ADMIN")
                    .requestMatchers("/api/me/**").authenticated()
                    // marking your own "position filled" notifications as read
                    .requestMatchers(HttpMethod.POST, "/api/actions/filled/read", "/api/actions/read").authenticated()
                    // the "last working day missing" pop-up: each user's own reminders (who gets them is checked in the service)
                    .requestMatchers("/api/actions/lwd-reminders", "/api/actions/lwd-reminders/**", "/api/actions/hire-date-reminders", "/api/actions/hire-date-reminders/**").authenticated()
                    // dashboard alerts: snoozing them for yourself, giving them to a colleague (what you may see is checked in the service)
                    .requestMatchers("/api/dashboard/alerts/**").authenticated()
                    .requestMatchers(HttpMethod.PUT, "/api/dashboard/target").hasAnyAuthority("PERM_REVENUE_TARGET", "PERM_ADMIN")
                    // administration
                    .requestMatchers("/api/system/speed").hasAuthority("PERM_ADMIN")
                    .requestMatchers(HttpMethod.GET, "/api/system/**").authenticated()
                    // moving the system date / running the daily job: administrators, or whoever was given the simulator
                    .requestMatchers("/api/system/**").hasAnyAuthority("PERM_ADMIN", "PERM_SIMULATE_DATE")
                    // titles: whoever sets them sees names, roles and titles, nothing else about users
                    .requestMatchers(HttpMethod.GET, "/api/users/titles").hasAnyAuthority("PERM_USER_TITLES", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.PUT, "/api/users/*/title").hasAnyAuthority("PERM_USER_TITLES", "PERM_ADMIN")
                    .requestMatchers("/api/users/**", "/api/roles/**", "/api/system/**", "/api/import/**", "/api/salary-increases/**").hasAuthority("PERM_ADMIN")
                    // Excel exports: only people given "Excel exports"
                    .requestMatchers("/api/employees/export", "/api/exports/**").hasAnyAuthority("PERM_EXPORT_EXCEL", "PERM_ADMIN")
                    // sections and fields a role may see (administrators always can)
                    .requestMatchers(HttpMethod.GET, "/api/invoices", "/api/invoices/**").hasAnyAuthority("PERM_SEE_INVOICES", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.GET, "/api/rewards", "/api/employees/*/rewards", "/api/employees/*/rewards/**").hasAnyAuthority("PERM_SEE_REWARDS", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.GET, "/api/employees/*/salary-changes").hasAnyAuthority("PERM_SEE_SALARY_INCREASES", "PERM_ADMIN")
                    // changing a line's position budget: seeing budgets and changing line items
                    .requestMatchers(HttpMethod.PUT, "/api/purchase-orders/*/line-items/*/position-budget").access(allOf("SEE_POSITION_BUDGET", "PO_LINES"))
                    .requestMatchers("/api/purchase-orders/*/position-budget-suggestions", "/api/purchase-orders/*/line-items/*/position-budget")
                        .hasAnyAuthority("PERM_SEE_POSITION_BUDGET", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.GET, "/api/purchase-orders/*/consumption").hasAnyAuthority("PERM_SEE_POS", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.GET, "/api/spocs", "/api/spocs/**").hasAnyAuthority("PERM_SEE_SPOC", "PERM_ADMIN")
                    // reports only read data (running one is a POST so the definition can be long)
                    .requestMatchers("/api/reports", "/api/reports/**").hasAnyAuthority("PERM_SEE_REPORTS", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.PUT, "/api/settings", "/api/settings/season", "/api/settings/festives/**").hasAuthority("PERM_ADMIN")
                    .requestMatchers("/api/audit/**").hasAuthority("PERM_AUDIT")
                    // charges on a PO line without a candidate: their own permission (adding and removing)
                    .requestMatchers(HttpMethod.POST, "/api/purchase-orders/*/line-items/*/charges").hasAnyAuthority("PERM_LINE_CHARGES", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.DELETE, "/api/purchase-orders/*/line-charges/*").hasAnyAuthority("PERM_LINE_CHARGES", "PERM_ADMIN")
                    // a person's rate on a line: current allocations need "Unit prices & billing dates", past ones their own permission (checked in the service)
                    .requestMatchers(HttpMethod.PUT, "/api/purchase-orders/*/assignments/*/rate").hasAnyAuthority("PERM_PO_PRICES", "PERM_RATE_PAST", "PERM_ADMIN")
                    // a PO added by mistake, deleted with everything on it: only with its own permission
                    .requestMatchers("/api/purchase-orders/*/delete-everything").hasAnyAuthority("PERM_PO_DELETE_ALL", "PERM_ADMIN")
                    // an open position, deleted for good: only with its own permission
                    .requestMatchers(HttpMethod.DELETE, "/api/vacancies/*").hasAnyAuthority("PERM_POSITION_DELETE", "PERM_ADMIN")
                    // who may see a client: administrators, or whoever was given "Client visibility" (for clients they see)
                    .requestMatchers("/api/clients/*/access", "/api/clients/access-choices").hasAnyAuthority("PERM_CLIENT_ACCESS", "PERM_ADMIN")
                    // taking a client's logo off is an edit of the client, not a deletion
                    .requestMatchers(HttpMethod.DELETE, "/api/clients/*/logo").hasAuthority("PERM_PROJECTS")
                    // the Talent Pool: starting the hiring form from it, deciding, then adding and assessing; seeing it is needed for all of them
                    .requestMatchers(HttpMethod.GET, "/api/talent/hire/*").hasAnyAuthority("PERM_EMPLOYEES_FILL", "PERM_ADMIN")
                    .requestMatchers("/api/talent/tables", "/api/talent/tables/*").hasAnyAuthority("PERM_SEE_TALENT", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.POST, "/api/talent/farewells/seen").hasAnyAuthority("PERM_SEE_TALENT", "PERM_ADMIN")
                    .requestMatchers("/api/talent/candidates/*/decision/**").access(adminOr("SEE_TALENT", "TALENT_DECIDE"))
                    .requestMatchers(HttpMethod.DELETE, "/api/talent/candidates/*").access(adminOr("SEE_TALENT", "TALENT_DECIDE"))
                    .requestMatchers(HttpMethod.GET, "/api/talent", "/api/talent/**").hasAnyAuthority("PERM_SEE_TALENT", "PERM_ADMIN")
                    .requestMatchers("/api/talent/**").access(adminOr("SEE_TALENT", "TALENT_EDIT"))
                    // seen by those who may see employees (the address itself: DtoMapper)
                    .requestMatchers(HttpMethod.GET, "/api/employees/*/picture").hasAnyAuthority("PERM_SEE_EMPLOYEES", "PERM_ADMIN")
                    // an employee's picture and LinkedIn profile: whoever may edit their name, contact or HR details
                    .requestMatchers(HttpMethod.GET, "/api/employees/*/linkedin-in-cv").hasAnyAuthority("PERM_EDIT_NAME_ID", "PERM_EDIT_CONTACTS", "PERM_EDIT_HR", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.PUT, "/api/employees/*/linkedin").hasAnyAuthority("PERM_EDIT_NAME_ID", "PERM_EDIT_CONTACTS", "PERM_EDIT_HR", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.POST, "/api/employees/*/picture").hasAnyAuthority("PERM_EDIT_NAME_ID", "PERM_EDIT_CONTACTS", "PERM_EDIT_HR", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.DELETE, "/api/employees/*/picture").hasAnyAuthority("PERM_EDIT_NAME_ID", "PERM_EDIT_CONTACTS", "PERM_EDIT_HR", "PERM_ADMIN")
                    // deletes: "Delete Records" plus the permission for that area
                    .requestMatchers(HttpMethod.DELETE, "/api/projects/**", "/api/clients/**").access(allOf("DELETE", "PROJECTS"))
                    .requestMatchers(HttpMethod.DELETE, "/api/purchase-orders/*/line-items/*").access(allOf("DELETE", "PO_LINES"))
                    .requestMatchers(HttpMethod.DELETE, "/api/purchase-orders/**").access(allOf("DELETE", "PO_EDIT"))
                    .requestMatchers(HttpMethod.DELETE, "/api/spocs/**").access(allOf("DELETE", "SPOC_DIRECTORY"))
                    // a file on a profile: whoever may attach it may take it off again
                    // personal documents (ID, passport...): only with their own permission, reading included
                    .requestMatchers("/api/employees/*/documents", "/api/employees/*/documents/**").hasAnyAuthority("PERM_PERSONAL_DOCS", "PERM_ADMIN")
                    // the blacklist and approving re-hires of blacklisted people: their own permissions
                    .requestMatchers("/api/employees/*/blacklist").hasAnyAuthority("PERM_BLACKLIST", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.POST, "/api/rehire-requests/*/approve", "/api/rehire-requests/*/decline").hasAnyAuthority("PERM_BLACKLIST_APPROVE", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.POST, "/api/rehire-requests").hasAnyAuthority("PERM_EMPLOYEES_ADD", "PERM_EMPLOYEES_FILL", "PERM_ADMIN")
                    // withdrawing: whoever sent it or an approver (checked in BlacklistService)
                    .requestMatchers(HttpMethod.DELETE, "/api/rehire-requests/*").authenticated()
                    // the resume a candidate was added from, kept as their caliber CV (Add candidate)
                    .requestMatchers(HttpMethod.POST, "/api/employees/*/attachments/resume-cv").hasAnyAuthority("PERM_EMPLOYEES_ADD", "PERM_EMPLOYEES_FILL", "PERM_EMPLOYEE_FILES", "PERM_ADMIN")
                    // notes on a profile: read with the profile, added (and changed by their author for 48 h) with "Add notes"
                    .requestMatchers(HttpMethod.POST, "/api/employees/*/notes").hasAnyAuthority("PERM_EMPLOYEE_NOTES", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.PUT, "/api/employees/*/notes/*").hasAnyAuthority("PERM_EMPLOYEE_NOTES", "PERM_ADMIN")
                    // files on a profile: seeing and opening them only for the people "Files & CVs on profiles" is ticked for
                    .requestMatchers(HttpMethod.GET, "/api/employees/*/attachments", "/api/employees/*/attachments/**").hasAnyAuthority("PERM_SEE_FILES", "PERM_EMPLOYEE_FILES", "PERM_ADMIN")
                    // files on a profile: adding, renaming, choosing the CV and removing them
                    .requestMatchers(HttpMethod.POST, "/api/employees/*/attachments", "/api/employees/*/attachments/**").hasAnyAuthority("PERM_EMPLOYEE_FILES", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.PUT, "/api/employees/*/attachments/**").hasAnyAuthority("PERM_EMPLOYEE_FILES", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.DELETE, "/api/employees/*/attachments/**").hasAnyAuthority("PERM_EMPLOYEE_FILES", "PERM_ADMIN")
                    // past PO work and rewards: their own permissions (removing one also needs "Delete Records")
                    .requestMatchers(HttpMethod.DELETE, "/api/employees/*/past-assignments/*").access(allOf("DELETE", "PAST_PO_WORK"))
                    .requestMatchers(HttpMethod.DELETE, "/api/employees/*/rewards/*").access(allOf("DELETE", "REWARDS_EDIT"))
                    .requestMatchers(HttpMethod.DELETE, "/api/employees/**").access(allOf("DELETE", "EDIT_NAME_ID"))
                    // merging removes one of the two records
                    .requestMatchers(HttpMethod.POST, "/api/employees/merge").access(allOf("DELETE", "EDIT_NAME_ID"))
                    .requestMatchers(HttpMethod.POST, "/api/purchase-orders/merge").access(allOf("DELETE", "PO_EDIT"))
                    .requestMatchers(HttpMethod.POST, "/api/projects/merge").access(allOf("DELETE", "PROJECTS"))
                    .requestMatchers(HttpMethod.DELETE, "/api/invoices/**").access(allOf("DELETE", "INVOICES"))
                    .requestMatchers(HttpMethod.DELETE, "/api/**").denyAll()
                    // everyone signed in can view
                    // people whose PO ended: how they go on
                    .requestMatchers("/api/po-end/**").hasAnyAuthority("PERM_PO_PRICES", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.GET, "/api/**").authenticated()
                    // changes, by area
                    .requestMatchers("/api/projects/**", "/api/clients/**").hasAuthority("PERM_PROJECTS")
                    // who a vacancy replaces / who filled it: its own permission, granted in Administration
                    .requestMatchers("/api/vacancies/*/links").hasAnyAuthority("PERM_VACANCY_LINKS", "PERM_ADMIN")
                    // the team of a position: its own permission
                    .requestMatchers("/api/vacancies/*/team").hasAnyAuthority("PERM_TEAMS", "PERM_ADMIN")
                    // the temporary unit price of someone working without a PO
                    .requestMatchers("/api/vacancies/*/temporary-price").hasAnyAuthority("PERM_PO_PRICES", "PERM_ADMIN")
                    // POs and positions, by what is being done
                    .requestMatchers(HttpMethod.PUT, "/api/vacancies/*/po").hasAnyAuthority("PERM_POSITION_PO", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.POST, "/api/vacancies").hasAnyAuthority("PERM_POSITIONS", "PERM_ADMIN")
                    .requestMatchers("/api/vacancies/**").hasAnyAuthority("PERM_POSITIONS", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.PUT, "/api/purchase-orders/*/vacancies/*/rate", "/api/purchase-orders/*/assignments/*/start-date", "/api/purchase-orders/*/assignments/*/period")
                        .hasAnyAuthority("PERM_PO_PRICES", "PERM_ADMIN")
                    .requestMatchers("/api/purchase-orders/*/line-items", "/api/purchase-orders/*/line-items/**").hasAnyAuthority("PERM_PO_LINES", "PERM_ADMIN")
                    .requestMatchers("/api/purchase-orders/spoc", "/api/spocs", "/api/spocs/**").hasAnyAuthority("PERM_SPOC_DIRECTORY", "PERM_ADMIN")
                    .requestMatchers("/api/purchase-orders", "/api/purchase-orders/**").hasAnyAuthority("PERM_PO_EDIT", "PERM_ADMIN")
                    // employees, by what is being done (adding vs filling a vacancy is checked again in EmployeeService.create)
                    // the hiring date of a position filled before it was known: whoever fills positions, edits profiles or is reminded about it
                    .requestMatchers(HttpMethod.PUT, "/api/employees/*/hire-date").hasAnyAuthority("PERM_EDIT_HR", "PERM_EMPLOYEES_FILL", "PERM_EMPLOYEES_ADD", "PERM_NOTIFY_HIRE_DATE", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.POST, "/api/employees", "/api/resumes/**").hasAnyAuthority("PERM_EMPLOYEES_ADD", "PERM_EMPLOYEES_FILL")
                    .requestMatchers("/api/employees/*/resign").hasAnyAuthority("PERM_MARK_RESIGNED", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.POST, "/api/employees/*/rehire").hasAnyAuthority("PERM_EMPLOYEES_ADD", "PERM_ADMIN")
                    .requestMatchers("/api/employees/*/last-working-day", "/api/employees/*/withdraw-resignation", "/api/employees/*/replacement-vacancy", "/api/employees/*/drop", "/api/employees/bulk/last-working-day", "/api/employees/renewals/**")
                        .hasAuthority("PERM_EMPLOYEES_RESIGN")
                    .requestMatchers("/api/employees/*/transfer").hasAuthority("PERM_EMPLOYEES_MOVE")
                    // billing someone's unit price across several PO lines: its own permission, granted in Administration
                    .requestMatchers("/api/employees/*/cost-splits", "/api/employees/*/cost-splits/**").hasAnyAuthority("PERM_COST_SPLIT", "PERM_ADMIN")
                    // recording who replaces whom closes the leaver's vacancy: like filling it
                    .requestMatchers("/api/employees/*/replaces", "/api/employees/*/replacement-position").hasAuthority("PERM_EMPLOYEES_FILL")
                    // bulk edit, past PO work, rewards, salary changes and the Employee ID: each its own permission
                    .requestMatchers(HttpMethod.POST, "/api/employees/bulk/edit").hasAnyAuthority("PERM_BULK_EDIT", "PERM_ADMIN")
                    .requestMatchers("/api/employees/*/past-assignments", "/api/employees/*/past-assignments/**", "/api/employees/*/assignments/*")
                        .hasAnyAuthority("PERM_PAST_PO_WORK", "PERM_ADMIN")
                    .requestMatchers("/api/employees/*/rewards", "/api/employees/*/rewards/**").hasAnyAuthority("PERM_REWARDS_EDIT", "PERM_ADMIN")
                    .requestMatchers("/api/employees/*/salary-changes", "/api/employees/*/salary-changes/**").hasAnyAuthority("PERM_EDIT_SALARY", "PERM_ADMIN")
                    .requestMatchers(HttpMethod.PUT, "/api/employees/*/work-email").hasAnyAuthority("PERM_EDIT_CONTACTS", "PERM_ADMIN")
                    .requestMatchers("/api/employees/*/confirm-employee-id").hasAnyAuthority("PERM_EDIT_NAME_ID", "PERM_ADMIN")
                    // the profile itself: any of the field permissions (each changed field is checked in EmployeeService.update)
                    .requestMatchers(HttpMethod.PUT, "/api/employees/*").hasAnyAuthority(Permission.PROFILE_EDITS.stream().map(Permission::authority).toArray(String[]::new))
                    .requestMatchers("/api/employees/**").hasAnyAuthority("PERM_ADMIN")
                    .requestMatchers("/api/invoices/**").hasAuthority("PERM_INVOICES")
                    .requestMatchers("/api/**").denyAll()
                    .requestMatchers("/swagger-ui/**", "/swagger-ui.html", "/v3/api-docs/**").authenticated()
                    .requestMatchers("/h2-console/**").hasAuthority("PERM_ADMIN")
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

    /** Administrators, or whoever has every listed permission. */
    private static org.springframework.security.authorization.AuthorizationManager<org.springframework.security.web.access.intercept.RequestAuthorizationContext>
            adminOr(String... permissions) {
        var all = allOf(permissions);
        var admin = allOf("ADMIN");
        return (auth, ctx) -> {
            var a = admin.authorize(auth, ctx);
            return a != null && a.isGranted() ? new AuthorizationDecision(true) : new AuthorizationDecision(all.authorize(auth, ctx).isGranted());
        };
    }

    /** Requires every listed permission (e.g. DELETE and POS). */
    private static org.springframework.security.authorization.AuthorizationManager<org.springframework.security.web.access.intercept.RequestAuthorizationContext>
            allOf(String... permissions) {
        return (auth, ctx) -> {
            Authentication a = auth.get();
            if (a == null) return new AuthorizationDecision(false);
            java.util.Set<String> held = new java.util.HashSet<>();
            for (GrantedAuthority g : a.getAuthorities()) held.add(g.getAuthority());
            for (String p : permissions) if (!held.contains("PERM_" + p)) return new AuthorizationDecision(false);
            return new AuthorizationDecision(true);
        };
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
