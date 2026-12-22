package com.poms.repository;

import com.poms.domain.AlertAssignment;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface AlertAssignmentRepository extends JpaRepository<AlertAssignment, Long> {
    List<AlertAssignment> findByAssignedToOrderByAssignedAtDesc(String username);
}
