package com.poms.repository;

import com.poms.domain.PoLineCharge;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface PoLineChargeRepository extends JpaRepository<PoLineCharge, Long> {
    @Query("select c from PoLineCharge c join fetch c.lineItem li join fetch li.purchaseOrder po join fetch po.project")
    List<PoLineCharge> findAllWithDetails();
    List<PoLineCharge> findByLineItemPurchaseOrderIdOrderByStartDateDescIdDesc(Long purchaseOrderId);
    long countByLineItemId(Long lineItemId);
    long countByLineItemPurchaseOrderId(Long purchaseOrderId);
}
