package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.AppUser;
import com.poms.domain.Delegation;
import com.poms.domain.Permission;
import com.poms.repository.AppUserRepository;
import com.poms.repository.DelegationRepository;
import com.poms.security.Access;
import com.poms.web.dto.AuthDtos.PermissionInfo;
import jakarta.servlet.http.HttpSession;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/**
 * Delegation: a user an administrator allowed to ("Delegate my permissions") lends some of their own permissions to
 * another user for a period. That user switches to "acting for" them; only then do they have those permissions
 * (on top of their own), and everything they do is recorded as on the delegator's behalf. Outside the dates, once
 * revoked, or when the delegator can no longer delegate (disabled, permission taken away), it stops on the next click.
 */
@Service
public class DelegationService {

    /** Session attribute: the delegation the signed-in user is acting under. */
    public static final String ACTING_FOR = "poms.actingFor";
    /** Never lent: administration, and delegating itself (no passing it on). */
    static final Set<Permission> NEVER = EnumSet.of(Permission.ADMIN, Permission.DELEGATE, Permission.OWN_TITLE);
    static final int MAX_DAYS = 366;

    public record UserRef(Long id, String username, String fullName) {}
    public record DelegationDto(Long id, UserRef delegator, UserRef delegate, List<String> permissions, LocalDate startDate,
                                LocalDate endDate, String reason, String status, Instant createdAt, Instant revokedAt, String revokedBy,
                                /* what the delegate gets from it right now (the delegator may have lost some since) */ List<String> effective) {}
    public record MyDelegations(boolean canDelegate, List<PermissionInfo> delegable, List<DelegationDto> given, List<DelegationDto> received,
                                Long actingFor, LocalDate today, /* every permission's name, for the lists */ Map<String, String> labels) {}
    /** password: the delegator's own password again, so nobody can lend someone's permissions from a session left open. */
    public record CreateRequest(Long delegateId, List<String> permissions, LocalDate startDate, LocalDate endDate, String reason, String password) {}
    /** While acting: whom for, and the permissions added on top of the user's own. */
    public record Acting(Long delegationId, String delegatorUsername, String delegatorName, Set<Permission> permissions) {}

    private final DelegationRepository delegations;
    private final AppUserRepository users;
    private final ClockService clock;
    private final AuditService audit;
    private final org.springframework.security.crypto.password.PasswordEncoder encoder;

    public DelegationService(DelegationRepository delegations, AppUserRepository users, ClockService clock, AuditService audit,
                             org.springframework.security.crypto.password.PasswordEncoder encoder) {
        this.encoder = encoder;
        this.delegations = delegations; this.users = users; this.clock = clock; this.audit = audit;
    }

    // ------------------------------------------------------------------ what a delegation gives, today

    /** The permissions the delegate gets from it today: those lent that the delegator still holds, if it is running. */
    Set<Permission> effective(Delegation d, LocalDate today) {
        Set<Permission> out = EnumSet.noneOf(Permission.class);
        AppUser from = d.getDelegator();
        if (!d.runsOn(today) || !from.isEnabled() || !mayDelegate(from)) return out;
        Set<Permission> own = from.getPermissionSet();
        for (Permission p : d.getPermissionSet())
            if (!NEVER.contains(p) && (own.contains(p) || own.contains(Permission.ADMIN))) out.add(p);
        return out;
    }

    private static boolean mayDelegate(AppUser u) {
        Set<Permission> own = u.getPermissionSet();
        return own.contains(Permission.DELEGATE) || own.contains(Permission.ADMIN);
    }

    /** For the security filter, on every request: the delegation this user acts under, if it still gives them anything. */
    @Transactional(readOnly = true)
    public Acting acting(Long delegationId, String username) {
        Delegation d = delegations.findById(delegationId).orElse(null);
        if (d == null || !d.getDelegate().getUsername().equals(username) || !d.getDelegate().isEnabled()) return null;
        Set<Permission> perms = effective(d, clock.today());
        if (perms.isEmpty()) return null;
        return new Acting(d.getId(), d.getDelegator().getUsername(), d.getDelegator().getFullName(), perms);
    }

    // ------------------------------------------------------------------ the signed-in user's own delegations

    @Transactional(readOnly = true)
    public MyDelegations mine(HttpSession session) {
        AppUser me = current();
        LocalDate today = clock.today();
        boolean can = mayDelegate(me);
        // in the catalog's order, so the screen can group them as Administration does
        List<PermissionInfo> delegable = !can ? List.of() : Arrays.stream(Permission.values())
                .filter(p -> !NEVER.contains(p) && (me.getPermissionSet().contains(Permission.ADMIN) || me.getPermissionSet().contains(p)))
                .map(UserService::info).toList();
        Map<String, String> labels = new LinkedHashMap<>();
        for (Permission p : Permission.values()) labels.put(p.name(), p.label());
        Object acting = session == null ? null : session.getAttribute(ACTING_FOR);
        Long actingFor = acting instanceof Long id && acting(id, me.getUsername()) != null ? id : null;
        return new MyDelegations(can, delegable,
                // once over (last day passed or ended early) it leaves both profiles; Administration and the audit log keep it
                delegations.findByDelegatorIdOrderByStartDateDesc(me.getId()).stream().map(d -> dto(d, today)).filter(DelegationService::current).toList(),
                delegations.findByDelegateIdOrderByStartDateDesc(me.getId()).stream().map(d -> dto(d, today)).filter(DelegationService::current).toList(),
                actingFor, today, labels);
    }

    /** People a delegation can go to: every other active user (name only). */
    @Transactional(readOnly = true)
    public List<UserRef> candidates() {
        AppUser me = current();
        return users.findAllByOrderByUsernameAsc().stream().filter(u -> u.isEnabled() && !u.getId().equals(me.getId()))
                .sorted(Comparator.comparing(AppUser::getFullName, String.CASE_INSENSITIVE_ORDER)).map(DelegationService::ref).toList();
    }

    @Transactional
    public DelegationDto create(CreateRequest req) {
        AppUser me = current();
        if (!mayDelegate(me))
            throw new ApiException(HttpStatus.FORBIDDEN, "Delegating needs the \"Delegate my permissions\" permission, given by an administrator.", null);
        // their own password once more before lending anything (checked first; the value is never stored or logged)
        if (req.password() == null || req.password().isEmpty() || me.getPasswordHash() == null || !encoder.matches(req.password(), me.getPasswordHash()))
            throw ApiException.rule("Your password is not correct.", Map.of("password", req.password() == null || req.password().isEmpty()
                    ? "Enter your password to confirm." : "That is not your password."));
        Map<String, String> errors = new LinkedHashMap<>();
        AppUser to = req.delegateId() == null ? null : users.findById(req.delegateId()).orElse(null);
        if (to == null || !to.isEnabled()) errors.put("delegateId", "Choose who will act for you.");
        else if (to.getId().equals(me.getId())) errors.put("delegateId", "Choose someone other than yourself.");
        Set<Permission> perms = EnumSet.noneOf(Permission.class);
        boolean admin = me.getPermissionSet().contains(Permission.ADMIN);
        for (String k : req.permissions() == null ? List.<String>of() : req.permissions()) {
            Permission p;
            try { p = Permission.valueOf(k); } catch (IllegalArgumentException ex) { errors.put("permissions", "Unknown permission: " + k); continue; }
            if (NEVER.contains(p)) errors.put("permissions", "\"" + p.label() + "\" can't be delegated.");
            else if (!admin && !me.getPermissionSet().contains(p)) errors.put("permissions", "You can only delegate permissions you have yourself (not \"" + p.label() + "\").");
            else perms.add(p);
        }
        if (perms.isEmpty() && !errors.containsKey("permissions")) errors.put("permissions", "Tick at least one permission to delegate.");
        LocalDate today = clock.today();
        if (req.startDate() == null) errors.put("startDate", "Choose the first day.");
        else if (req.startDate().isBefore(today)) errors.put("startDate", "It can't start before today (" + today + ").");
        if (req.endDate() == null) errors.put("endDate", "Choose the last day.");
        else if (req.startDate() != null && req.endDate().isBefore(req.startDate())) errors.put("endDate", "The last day can't be before the first.");
        else if (req.startDate() != null && ChronoUnit.DAYS.between(req.startDate(), req.endDate()) >= MAX_DAYS) errors.put("endDate", "A delegation can last a year at most.");
        if (!errors.isEmpty()) throw ApiException.rule("The delegation can't be saved.", errors);
        String reason = req.reason() == null || req.reason().isBlank() ? null : req.reason().trim();
        if (reason != null && reason.length() > 500) reason = reason.substring(0, 500);
        Delegation d = delegations.save(new Delegation(me, to, perms, req.startDate(), req.endDate(), reason));
        audit.record("DELEGATION_GRANTED", "User", me.getId(), me.getUsername(),
                "to " + to.getFullName() + " (" + to.getUsername() + ") from " + d.getStartDate() + " to " + d.getEndDate() + ": "
                        + String.join(", ", perms.stream().map(Permission::label).toList()) + (reason == null ? "" : "; reason: " + reason));
        return dto(d, today);
    }

    /** Ends it now: by whoever gave it, or an administrator. */
    @Transactional
    public DelegationDto revoke(Long id) {
        Delegation d = delegations.findById(id).orElseThrow(() -> ApiException.notFound("Delegation not found."));
        String me = AuditService.currentUser();
        boolean mine = d.getDelegator().getUsername().equals(me);
        if (!mine && !Access.can(Permission.ADMIN))
            throw new ApiException(HttpStatus.FORBIDDEN, "Only the person who gave it or an administrator can end a delegation.", null);
        LocalDate today = clock.today();
        if (d.getRevokedAt() != null || today.isAfter(d.getEndDate()))
            throw ApiException.rule("This delegation has already ended.");
        d.revoke(me);
        audit.record("DELEGATION_REVOKED", "User", d.getDelegator().getId(), d.getDelegator().getUsername(),
                "to " + d.getDelegate().getFullName() + " (" + d.getDelegate().getUsername() + "), " + d.getStartDate() + " to " + d.getEndDate()
                        + (mine ? "" : "; ended by " + me));
        return dto(d, today);
    }

    /** Every delegation, newest first (administration). */
    @Transactional(readOnly = true)
    public List<DelegationDto> all() {
        LocalDate today = clock.today();
        return delegations.findAllByOrderByStartDateDescIdDesc().stream().map(d -> dto(d, today)).toList();
    }

    // ------------------------------------------------------------------ acting for someone

    @Transactional
    public MyDelegations startActing(Long id, HttpSession session) {
        AppUser me = current();
        Acting a = acting(id, me.getUsername());
        if (a == null) throw ApiException.rule("This delegation isn't running.", Map.of("delegation",
                "It hasn't started, has ended or was ended early, or the person who gave it can no longer delegate."));
        session.setAttribute(ACTING_FOR, id);
        audit.record("DELEGATION_ACTING", "User", me.getId(), me.getUsername(), "started acting for " + a.delegatorName() + " (" + a.delegatorUsername() + ")");
        return mine(session);
    }

    @Transactional
    public MyDelegations stopActing(HttpSession session) {
        if (session != null && session.getAttribute(ACTING_FOR) != null) {
            session.removeAttribute(ACTING_FOR);
            AppUser me = current();
            audit.record("DELEGATION_STOPPED", "User", me.getId(), me.getUsername(), "stopped acting for someone else");
        }
        return mine(session);
    }

    // ------------------------------------------------------------------ helpers

    private AppUser current() {
        return users.findByUsername(AuditService.currentUser()).orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED, "Please sign in.", null));
    }

    private static boolean current(DelegationDto d) { return !d.status().equals("ENDED") && !d.status().equals("REVOKED"); }

    private static UserRef ref(AppUser u) { return new UserRef(u.getId(), u.getUsername(), u.getFullName()); }

    private DelegationDto dto(Delegation d, LocalDate today) {
        String status = d.getRevokedAt() != null ? "REVOKED" : today.isBefore(d.getStartDate()) ? "UPCOMING" : today.isAfter(d.getEndDate()) ? "ENDED"
                : !d.getDelegator().isEnabled() || !mayDelegate(d.getDelegator()) ? "SUSPENDED" : "ACTIVE";
        return new DelegationDto(d.getId(), ref(d.getDelegator()), ref(d.getDelegate()), d.getPermissionSet().stream().map(Enum::name).toList(),
                d.getStartDate(), d.getEndDate(), d.getReason(), status, d.getCreatedAt(), d.getRevokedAt(), d.getRevokedBy(),
                effective(d, today).stream().map(Enum::name).toList());
    }
}
