package com.poms.repository;

import com.poms.domain.PoAssignment;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface PoAssignmentRepository extends JpaRepository<PoAssignment, Long> {

    @EntityGraph(attributePaths = {"lineItem", "lineItem.purchaseOrder", "lineItem.purchaseOrder.project"})
    List<PoAssignment> findByEmployeeIdOrderByStartDateDesc(Long employeeId);

    @EntityGraph(attributePaths = {"lineItem", "lineItem.purchaseOrder", "lineItem.purchaseOrder.project"})
    Optional<PoAssignment> findFirstByEmployeeIdAndActiveTrue(Long employeeId);

    long countByLineItemIdAndActiveTrue(Long lineItemId);
    long countByLineItemId(Long lineItemId);
    long countByLineItemPurchaseOrderId(Long purchaseOrderId);
    List<PoAssignment> findByLineItemPurchaseOrderId(Long purchaseOrderId);
    List<PoAssignment> findByLineItemIdAndActiveTrue(Long lineItemId);

    /** Everything needed for dashboard + invoicing in a single query. */
    @EntityGraph(attributePaths = {"employee", "lineItem", "lineItem.purchaseOrder", "lineItem.purchaseOrder.project"})
    @Query("select a from PoAssignment a")
    List<PoAssignment> findAllWithDetails();
}
