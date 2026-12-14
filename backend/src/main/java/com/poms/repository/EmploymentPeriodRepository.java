package com.poms.repository;

import com.poms.domain.EmploymentPeriod;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface EmploymentPeriodRepository extends JpaRepository<EmploymentPeriod, Long> {
    List<EmploymentPeriod> findByEmployeeIdOrderByHireDateDesc(Long employeeId);
}
