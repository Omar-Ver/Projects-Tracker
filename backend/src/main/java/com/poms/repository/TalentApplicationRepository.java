package com.poms.repository;

import com.poms.domain.TalentApplication;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface TalentApplicationRepository extends JpaRepository<TalentApplication, Long> {
    List<TalentApplication> findByCandidateId(Long candidateId);
    List<TalentApplication> findByVacancyId(Long vacancyId);
    List<TalentApplication> findByClosedBy(Long acceptanceId);
    Optional<TalentApplication> findByCandidateIdAndVacancyId(Long candidateId, Long vacancyId);

    /** Hired from the pool, and either still to join or joined (or hired) since these days: [application, candidate, employee]. */
    @Query("select a, c, e from TalentApplication a, TalentCandidate c join c.hiredEmployee e where a.candidateId = c.id and a.hiredAt is not null"
            + " and a.status = com.poms.domain.TalentApplication.Status.ACCEPTED and e.status <> com.poms.domain.EmployeeStatus.RESIGNED"
            + " and (e.hireDatePending = true or e.hireDate >= :since or a.hiredAt >= :hiredSince) order by a.id")
    List<Object[]> joining(LocalDate since, Instant hiredSince);

    /** The position was opened again under a new ID: whoever is in the running goes on there. */
    @Modifying(flushAutomatically = true)
    @Query("update TalentApplication a set a.vacancyId = :to where a.vacancyId = :from and a.status = com.poms.domain.TalentApplication.Status.IN")
    int moveRunning(Long from, Long to);
}
