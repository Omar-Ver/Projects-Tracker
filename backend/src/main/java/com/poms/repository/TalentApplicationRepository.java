package com.poms.repository;

import com.poms.domain.TalentApplication;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface TalentApplicationRepository extends JpaRepository<TalentApplication, Long> {
    List<TalentApplication> findByCandidateId(Long candidateId);
    List<TalentApplication> findByVacancyId(Long vacancyId);
    List<TalentApplication> findByClosedBy(Long acceptanceId);
    Optional<TalentApplication> findByCandidateIdAndVacancyId(Long candidateId, Long vacancyId);
}
