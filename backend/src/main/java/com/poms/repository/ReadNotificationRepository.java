package com.poms.repository;

import com.poms.domain.ReadNotification;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ReadNotificationRepository extends JpaRepository<ReadNotification, Long> {
    List<ReadNotification> findByUsernameAndKind(String username, String kind);
    boolean existsByUsernameAndKindAndRefKey(String username, String kind, String refKey);
}
