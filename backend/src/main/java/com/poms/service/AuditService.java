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

/** Activity log: records who changed what. Runs inside the caller's transaction. */
@Service
public class AuditService {

    private final AuditRepository repo;

    public AuditService(AuditRepository repo) { this.repo = repo; }

    @Transactional
    public void record(String action, String entityType, String entityRef, String details) {
        repo.save(new AuditEntry(currentUser(), action, entityType, entityRef, details));
    }

    @Transactional(readOnly = true)
    public List<AuditDto> recent(int limit) {
        return repo.findAllByOrderByOccurredAtDescIdDesc(PageRequest.of(0, Math.max(1, Math.min(limit, 1000)))).stream()
                .map(a -> new AuditDto(a.getId(), a.getOccurredAt(), a.getUsername(), a.getAction(), a.getEntityType(),
                        a.getEntityRef(), a.getDetails()))
                .toList();
    }

    public static String currentUser() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        return a == null || a instanceof AnonymousAuthenticationToken || !a.isAuthenticated() ? "system" : a.getName();
    }
}
