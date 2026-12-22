package com.poms.repository;

import com.poms.domain.EmployeeAttachment;
import com.poms.domain.TalentFile;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface TalentFileRepository extends JpaRepository<TalentFile, Long> {
    /** Everything but the contents. */
    interface Row {
        Long getId();
        Long getCandidateId();
        TalentFile.Purpose getPurpose();
        EmployeeAttachment.Kind getKind();
        String getFileName();
        String getContentType();
        long getSizeBytes();
        String getUploadedBy();
        Instant getUploadedAt();
    }
    List<Row> findAllByOrderByIdAsc();
    Optional<TalentFile> findByIdAndCandidateId(Long id, Long candidateId);
    Optional<TalentFile> findFirstByCandidateIdAndPurposeOrderByIdDesc(Long candidateId, TalentFile.Purpose purpose);
    List<TalentFile> findByCandidateIdAndPurpose(Long candidateId, TalentFile.Purpose purpose);
}
