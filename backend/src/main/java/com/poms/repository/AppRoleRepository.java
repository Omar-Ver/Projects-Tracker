package com.poms.repository;

import com.poms.domain.AppRole;
import com.poms.domain.UserRole;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface AppRoleRepository extends JpaRepository<AppRole, Long> {
    List<AppRole> findAllByOrderByIdAsc();
    boolean existsByNameIgnoreCase(String name);
    Optional<AppRole> findByNameIgnoreCase(String name);
    Optional<AppRole> findFirstByPreset(UserRole preset);
}
