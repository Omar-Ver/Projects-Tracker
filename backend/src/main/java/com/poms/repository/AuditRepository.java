package com.poms.repository;

import com.poms.domain.AuditEntry;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface AuditRepository extends JpaRepository<AuditEntry, Long> {
    /** Everything recorded in [from, to). */
    List<AuditEntry> findByOccurredAtGreaterThanEqualAndOccurredAtLessThan(java.time.Instant from, java.time.Instant to);
    List<AuditEntry> findAllByOrderByOccurredAtDescIdDesc(Pageable page);
    List<AuditEntry> findByEntityTypeAndEntityIdOrderByOccurredAtDescIdDesc(String entityType, Long entityId);

    /** Recent changes to some kinds of records, newest first (change notifications). */
    List<AuditEntry> findTop300ByEntityTypeInAndOccurredAtAfterOrderByOccurredAtDescIdDesc(java.util.Collection<String> entityTypes, java.time.Instant after);
}
