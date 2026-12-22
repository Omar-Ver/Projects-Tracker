package com.poms.service;

import com.poms.domain.Employee;
import com.poms.security.Access;
import jakarta.annotation.PostConstruct;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.engine.spi.SessionFactoryImplementor;
import org.hibernate.event.service.spi.EventListenerRegistry;
import org.hibernate.event.spi.EventType;
import org.hibernate.event.spi.PostUpdateEvent;
import org.hibernate.event.spi.PostUpdateEventListener;
import org.hibernate.persister.entity.EntityPersister;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;

/**
 * When each field of a candidate's profile was last changed, and by whom.
 * <p>
 * Hooked into Hibernate: whenever an employee record is saved, every field whose stored value really changed
 * gets "updated now, by this user", whichever screen or job changed it (profile edit, bulk edit, last working
 * day, renewal, salary increase, the daily status job). New records are not counted, so a field still as it was
 * first entered has no date.
 */
@Component
public class EmployeeFieldUpdates implements PostUpdateEventListener {

    public record FieldUpdate(String field, Instant at, String by, /* under a delegation: whose behalf */ String onBehalfOf) {}

    /** Technical columns, or copies of other fields: never shown as "updated". */
    private static final Set<String> IGNORED = Set.of("emailNormalized", "workEmailNormalized", "phoneNormalized", "systemEmployeeId",
            "createdAt", "updatedAt", "replacementRequested");

    private final EntityManagerFactory emf;
    private final JdbcTemplate jdbc;

    public EmployeeFieldUpdates(EntityManagerFactory emf, JdbcTemplate jdbc) { this.emf = emf; this.jdbc = jdbc; }

    @PostConstruct
    void register() {
        emf.unwrap(SessionFactoryImplementor.class).getServiceRegistry().requireService(EventListenerRegistry.class)
                .appendListeners(EventType.POST_UPDATE, this);
    }

    @Override
    public void onPostUpdate(PostUpdateEvent event) {
        if (!(event.getEntity() instanceof Employee e) || event.getOldState() == null) return;
        String[] names = event.getPersister().getPropertyNames();
        Object[] before = event.getOldState(), after = event.getState();
        Timestamp at = Timestamp.from(Instant.now());
        String by = currentUser(), onBehalfOf = AuditService.onBehalfOf();
        for (int i = 0; i < names.length; i++) {
            if (IGNORED.contains(names[i]) || same(before[i], after[i])) continue;
            // same transaction and connection as the change itself: rolled back with it
            int n = jdbc.update("UPDATE employee_field_updates SET updated_at = ?, updated_by = ?, on_behalf_of = ? WHERE employee_id = ? AND field = ?",
                    at, by, onBehalfOf, e.getId(), names[i]);
            if (n == 0) jdbc.update("INSERT INTO employee_field_updates (employee_id, field, updated_at, updated_by, on_behalf_of) VALUES (?, ?, ?, ?, ?)",
                    e.getId(), names[i], at, by, onBehalfOf);
        }
    }

    @Override
    public boolean requiresPostCommitHandling(EntityPersister persister) { return false; }

    /** The fields of one employee that have been changed, newest first; only those this user may see. */
    public List<FieldUpdate> forEmployee(Long employeeId) {
        boolean contacts = Access.seesContacts(), salary = Access.seesSalary(), budget = Access.seesBudget();
        return jdbc.query("SELECT field, updated_at, updated_by, on_behalf_of FROM employee_field_updates WHERE employee_id = ? ORDER BY updated_at DESC",
                        (rs, i) -> new FieldUpdate(rs.getString(1), rs.getTimestamp(2).toInstant(), rs.getString(3), rs.getString(4)), employeeId)
                .stream()
                .filter(u -> contacts || !(u.field().equals("email") || u.field().equals("workEmail") || u.field().equals("phone")))
                .filter(u -> salary || !u.field().equals("monthlySalary"))
                .filter(u -> budget || !u.field().equals("positionBudget"))
                .toList();
    }

    /** Blank text and no value count as the same; 1000 and 1000.00 too. */
    private static boolean same(Object a, Object b) {
        if (a instanceof String s && s.isBlank()) a = null;
        if (b instanceof String s && s.isBlank()) b = null;
        if (a instanceof BigDecimal x && b instanceof BigDecimal y) return x.compareTo(y) == 0;
        return Objects.equals(a, b);
    }

    private static String currentUser() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth == null || !auth.isAuthenticated() || "anonymousUser".equals(auth.getName()) ? "system" : auth.getName();
    }
}
