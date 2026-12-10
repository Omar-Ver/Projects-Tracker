package com.poms.repository;

import com.poms.domain.LwdReminder;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface LwdReminderRepository extends JpaRepository<LwdReminder, Long> {
    List<LwdReminder> findByUsername(String username);
    Optional<LwdReminder> findByUsernameAndEmployeeId(String username, Long employeeId);
    void deleteByEmployeeId(Long employeeId);
}
