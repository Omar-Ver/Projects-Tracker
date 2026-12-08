package com.poms.repository;

import com.poms.domain.CostSplit;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface CostSplitRepository extends JpaRepository<CostSplit, Long> {

    @EntityGraph(attributePaths = {"assignment", "assignment.lineItem", "assignment.lineItem.purchaseOrder", "shares",
            "shares.lineItem", "shares.lineItem.purchaseOrder", "shares.lineItem.purchaseOrder.project"})
    List<CostSplit> findByEmployeeIdOrderByStartDateDescIdDesc(Long employeeId);

    /** Every split still in force, with what is needed to bill it (one query for invoices and dashboards). */
    @EntityGraph(attributePaths = {"assignment", "shares", "shares.lineItem", "shares.lineItem.purchaseOrder",
            "shares.lineItem.purchaseOrder.project"})
    @Query("select s from CostSplit s where s.status = 'ACTIVE'")
    List<CostSplit> findAllActiveWithShares();

    @EntityGraph(attributePaths = {"shares", "shares.lineItem"})
    List<CostSplit> findByAssignmentIdAndStatus(Long assignmentId, String status);

    @Query("select count(sh) from CostSplitShare sh where sh.lineItem.id = :lineId")
    long countSharesOnLine(@org.springframework.data.repository.query.Param("lineId") Long lineId);

    @Query("select count(sh) from CostSplitShare sh where sh.lineItem.purchaseOrder.id = :poId")
    long countSharesOnPo(@org.springframework.data.repository.query.Param("poId") Long poId);
}
