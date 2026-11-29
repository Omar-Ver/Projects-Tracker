package com.poms.repository;

import com.poms.domain.SalaryChange;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;

public interface SalaryChangeRepository extends JpaRepository<SalaryChange, Long> {
    List<SalaryChange> findByStatusAndEffectiveDateLessThanEqualOrderByEffectiveDateAscIdAsc(SalaryChange.Status status, LocalDate date);
    List<SalaryChange> findByStatusAndEffectiveDateAfterOrderByEffectiveDateDescIdDesc(SalaryChange.Status status, LocalDate date);
    List<SalaryChange> findByEmployeeIdOrderByEffectiveDateDescIdDesc(Long employeeId);
    List<SalaryChange> findByBatchId(String batchId);
    List<SalaryChange> findByStatusInOrderByEffectiveDateDescIdDesc(Collection<SalaryChange.Status> statuses);
}
