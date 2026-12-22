package com.poms.repository;

import com.poms.domain.Employee;
import com.poms.domain.EmployeeStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

public interface EmployeeRepository extends JpaRepository<Employee, Long> {
    Optional<Employee> findByEmployeeIdIgnoreCase(String employeeId);
    /** Several people by their employee IDs, given in upper case. */
    @Query("select e from Employee e where upper(e.employeeId) in :upperIds")
    List<Employee> findByEmployeeIds(java.util.Collection<String> upperIds);
    Optional<Employee> findByEmailNormalized(String emailNormalized);
    Optional<Employee> findByWorkEmailNormalized(String workEmailNormalized);
    Optional<Employee> findByPhoneNormalized(String phoneNormalized);

    /** Employees whose LWD has passed but are not yet marked RESIGNED. */
    @Query("select e from Employee e where e.lastWorkingDay is not null and e.lastWorkingDay < :today and e.status <> com.poms.domain.EmployeeStatus.RESIGNED")
    List<Employee> findDueForResignation(LocalDate today);

    List<Employee> findByStatus(EmployeeStatus status);

    @Query("select e.employeeId from Employee e where upper(e.employeeId) like upper(concat(:prefix, '%'))")
    List<String> findEmployeeIdsWithPrefix(String prefix);
}
