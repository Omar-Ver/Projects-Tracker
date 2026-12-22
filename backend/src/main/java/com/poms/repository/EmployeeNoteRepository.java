package com.poms.repository;

import com.poms.domain.EmployeeNote;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface EmployeeNoteRepository extends JpaRepository<EmployeeNote, Long> {
    List<EmployeeNote> findByEmployeeIdOrderByCreatedAtDescIdDesc(Long employeeId);
    Optional<EmployeeNote> findFirstByEmployeeIdOrderByCreatedAtDescIdDesc(Long employeeId);
}
