package com.poms.repository;

import com.poms.domain.HireDateReminder;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface HireDateReminderRepository extends JpaRepository<HireDateReminder, Long> {
    List<HireDateReminder> findByUsername(String username);
    Optional<HireDateReminder> findByUsernameAndEmployeeId(String username, Long employeeId);
    void deleteByEmployeeId(Long employeeId);
}
