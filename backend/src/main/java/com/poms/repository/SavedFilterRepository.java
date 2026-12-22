package com.poms.repository;

import com.poms.domain.SavedFilter;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface SavedFilterRepository extends JpaRepository<SavedFilter, Long> {
    List<SavedFilter> findByUsernameAndScopeOrderByNameAsc(String username, String scope);
    /** Shared by anyone, for one screen. */
    List<SavedFilter> findByScopeAndSharedTrueOrderByNameAsc(String scope);
    Optional<SavedFilter> findByUsernameAndScopeAndNameIgnoreCase(String username, String scope, String name);
}
