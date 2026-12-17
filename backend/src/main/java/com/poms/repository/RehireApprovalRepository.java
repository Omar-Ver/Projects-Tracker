package com.poms.repository;

import com.poms.domain.RehireApproval;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

public interface RehireApprovalRepository extends JpaRepository<RehireApproval, Long> {
    @Query("select a from RehireApproval a join fetch a.employee where a.status = :status order by a.requestedAt, a.id")
    List<RehireApproval> findByStatusWithEmployee(RehireApproval.Status status);

    @Query("select a from RehireApproval a join fetch a.employee where a.employee.id = :employeeId order by a.requestedAt desc, a.id desc")
    List<RehireApproval> findByEmployeeIdWithEmployee(Long employeeId);

    Optional<RehireApproval> findFirstByEmployeeIdAndStatus(Long employeeId, RehireApproval.Status status);

    /** Requests this user sent that were decided since a date (approved or declined), newest first. */
    @Query("select a from RehireApproval a join fetch a.employee where lower(a.requestedBy) = lower(:username)"
            + " and a.status in (com.poms.domain.RehireApproval.Status.APPROVED, com.poms.domain.RehireApproval.Status.DECLINED)"
            + " and a.decidedAt > :since order by a.decidedAt desc")
    List<RehireApproval> findDecidedFor(String username, Instant since);

    List<RehireApproval> findByEmployeeId(Long employeeId);
}
