package com.poms.repository;

import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface AppUserRepository extends JpaRepository<AppUser, Long> {
    Optional<AppUser> findByUsername(String username);
    boolean existsByUsername(String username);
    Optional<AppUser> findByLoginName(String loginName);
    List<AppUser> findByEmailIgnoreCase(String email);
    long countByRoleAndEnabledTrue(UserRole role);
    List<AppUser> findAllByOrderByUsernameAsc();
}
