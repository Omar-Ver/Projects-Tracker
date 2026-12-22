package com.poms.repository;

import com.poms.domain.AlertSnooze;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface AlertSnoozeRepository extends JpaRepository<AlertSnooze, Long> {
    List<AlertSnooze> findByUsername(String username);
}
