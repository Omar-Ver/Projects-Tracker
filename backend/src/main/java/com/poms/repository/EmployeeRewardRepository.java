package com.poms.repository;

import com.poms.domain.EmployeeReward;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface EmployeeRewardRepository extends JpaRepository<EmployeeReward, Long> {
    List<EmployeeReward> findByEmployeeIdOrderByBillingYearDescBillingMonthDescIdDesc(Long employeeId);
    List<EmployeeReward> findByBillingYearAndBillingMonth(int year, int month);
    long countByLineItemId(Long lineItemId);
    long countByLineItemPurchaseOrderId(Long purchaseOrderId);
    List<EmployeeReward> findByLineItemPurchaseOrderId(Long purchaseOrderId);
}
