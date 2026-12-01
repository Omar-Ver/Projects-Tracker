package com.poms.repository;

import com.poms.domain.PoLineItem;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PoLineItemRepository extends JpaRepository<PoLineItem, Long> {

    /** Merge: re-parents every line of one PO onto another (people, vacancies and rewards follow their line). */
    @Modifying
    @Query("update PoLineItem li set li.purchaseOrder.id = :to where li.purchaseOrder.id = :from")
    int moveLines(@Param("from") Long fromPoId, @Param("to") Long toPoId);
}
