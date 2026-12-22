package com.poms.repository;

import com.poms.domain.TalentCandidate;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;

public interface TalentCandidateRepository extends JpaRepository<TalentCandidate, Long> {
    /** Everyone still in the pool (discarded included): the hired ones are employees now. */
    List<TalentCandidate> findByHiredEmployeeIsNullOrderByIdAsc();
    List<TalentCandidate> findByDiscardedAtBefore(Instant when);
}
