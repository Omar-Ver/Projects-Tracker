package com.poms.repository;

import com.poms.domain.PurchaseOrder;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;

public interface PurchaseOrderRepository extends JpaRepository<PurchaseOrder, Long> {
    /** POs whose SPOC is this person (names compare case-insensitively). */
    List<PurchaseOrder> findBySpocNameIgnoreCase(String spocName);

    boolean existsByPoNumberIgnoreCase(String poNumber);
    boolean existsByPoNumberIgnoreCaseAndIdNot(String poNumber, Long id);
    long countByProjectId(Long projectId);

    Optional<PurchaseOrder> findByPoNumberIgnoreCase(String poNumber);

    @EntityGraph(attributePaths = {"project", "lineItems"})
    @Query("select distinct p from PurchaseOrder p order by p.poNumber")
    List<PurchaseOrder> findAllWithDetails();
}
