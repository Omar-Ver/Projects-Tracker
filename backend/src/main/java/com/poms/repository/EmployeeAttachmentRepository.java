package com.poms.repository;

import com.poms.domain.EmployeeAttachment;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface EmployeeAttachmentRepository extends JpaRepository<EmployeeAttachment, Long> {

    /** A row of the list: everything but the file contents (a closed projection selects only these columns). */
    interface Row {
        Long getId();
        EmployeeAttachment.Kind getKind();
        String getFileName();
        String getContentType();
        long getSizeBytes();
        String getNote();
        String getUploadedBy();
        Instant getUploadedAt();
        Boolean getCv();
        String getDocType();
    }

    /** The caliber CV first, then newest first. */
    List<Row> findByEmployeeIdAndPersonalOrderByCvDescUploadedAtDescIdDesc(Long employeeId, boolean personal);

    List<EmployeeAttachment> findByEmployeeIdAndPersonalFalseAndCvTrue(Long employeeId);

    Optional<EmployeeAttachment> findByIdAndEmployeeId(Long id, Long employeeId);
}
