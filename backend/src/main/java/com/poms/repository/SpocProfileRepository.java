package com.poms.repository;

import com.poms.domain.SpocProfile;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface SpocProfileRepository extends JpaRepository<SpocProfile, Long> {
    Optional<SpocProfile> findByNameIgnoreCase(String name);
    boolean existsByNameIgnoreCaseAndIdNot(String name, Long id);
}
