package com.poms.repository;

import com.poms.domain.VacancyStatus;
import com.poms.domain.VacantPosition;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface VacantPositionRepository extends JpaRepository<VacantPosition, Long> {

    long countByLineItemIdAndStatus(Long lineItemId, VacancyStatus status);
    long countByLineItemId(Long lineItemId);

    List<VacantPosition> findByVacatedByIdAndStatus(Long employeeId, VacancyStatus status);
    List<VacantPosition> findByVacatedById(Long employeeId);
    List<VacantPosition> findByVacatedByIdAndStatusIn(Long employeeId, java.util.Collection<VacancyStatus> statuses);
    /** The person's replacement vacancies still to fill: open or on hold. */
    default List<VacantPosition> findLiveByVacatedById(Long employeeId) {
        return findByVacatedByIdAndStatusIn(employeeId, List.of(VacancyStatus.OPEN, VacancyStatus.ON_HOLD));
    }
    List<VacantPosition> findByFilledById(Long employeeId);
    List<VacantPosition> findByLineItemId(Long lineItemId);
    List<VacantPosition> findByLineItemPurchaseOrderId(Long purchaseOrderId);

    @EntityGraph(attributePaths = {"lineItem", "lineItem.purchaseOrder", "lineItem.purchaseOrder.project", "vacatedBy", "filledBy", "project"})
    @Query("select v from VacantPosition v order by v.createdAt desc")
    List<VacantPosition> findAllWithDetails();
}
