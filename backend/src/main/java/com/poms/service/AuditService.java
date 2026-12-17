package com.poms.service;

import com.poms.domain.AuditEntry;
import com.poms.repository.AuditRepository;
import com.poms.web.dto.SettingsDtos.AuditDto;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Immutable audit log: who changed what, and when. Rows linked to a record (entity type + id) also
 * form that record's change-history timeline. Runs inside the caller's transaction.
 */
@Service
public class AuditService {

    private final AuditRepository repo;

    public AuditService(AuditRepository repo) { this.repo = repo; }

    /** Event linked to a record, e.g. ("PO_UPDATED", "PurchaseOrder", 7, "PO-2026-001", "period ..."). */
    @Transactional
    public void record(String action, String entityType, Long entityId, String entityRef, String details) {
        AuditEntry e = new AuditEntry(currentUser(), action, entityType, entityId, entityRef, details);
        e.setOnBehalfOf(onBehalfOf());
        repo.save(e);
    }

    /** Event not tied to a single record (settings, sign-in failures...). */
    @Transactional
    public void record(String action, String entityType, String entityRef, String details) {
        record(action, entityType, null, entityRef, details);
    }

    /** Automatic changes (e.g. the nightly resignation job) are attributed to "system". */
    @Transactional
    public void recordSystem(String action, String entityType, Long entityId, String entityRef, String details) {
        repo.save(new AuditEntry("system", action, entityType, entityId, entityRef, details));
    }

    @Transactional(readOnly = true)
    public List<AuditDto> recent(int limit) {
        return repo.findAllByOrderByOccurredAtDescIdDesc(PageRequest.of(0, Math.max(1, Math.min(limit, 5000)))).stream()
                .map(AuditService::dto).toList();
    }

    /** Change history of one record, newest first. */
    @Transactional(readOnly = true)
    public List<AuditDto> history(String entityType, Long entityId) {
        return repo.findByEntityTypeAndEntityIdOrderByOccurredAtDescIdDesc(entityType, entityId).stream()
                .map(AuditService::dto).toList();
    }

    private static AuditDto dto(AuditEntry a) {
        return new AuditDto(a.getId(), a.getOccurredAt(), a.getUsername(), a.getAction(), a.getEntityType(),
                a.getEntityId(), a.getEntityRef(), a.getDetails(), a.getOnBehalfOf());
    }

    /** Request attribute set while a delegate acts for someone: that user's username. */
    public static final String ON_BEHALF_OF = "poms.onBehalfOf";

    /** Whom the current request acts for (a delegation), or null. */
    public static String onBehalfOf() {
        var attrs = org.springframework.web.context.request.RequestContextHolder.getRequestAttributes();
        Object v = attrs == null ? null : attrs.getAttribute(ON_BEHALF_OF, org.springframework.web.context.request.RequestAttributes.SCOPE_REQUEST);
        return v instanceof String s ? s : null;
    }

    public static String currentUser() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        return a == null || a instanceof AnonymousAuthenticationToken || !a.isAuthenticated() ? "system" : a.getName();
    }
}
