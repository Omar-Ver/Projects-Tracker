package com.poms.repository;

import com.poms.domain.Project;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ProjectRepository extends JpaRepository<Project, Long> {
    boolean existsByNameIgnoreCase(String name);
    boolean existsByNameIgnoreCaseAndIdNot(String name, Long id);
    java.util.List<Project> findBySpocNameIgnoreCase(String spocName);
    /** A project whose SPOC has this e-mail address, whatever its upper/lower case. */
    java.util.Optional<Project> findFirstBySpocEmailIgnoreCaseAndSpocNameIsNotNullOrderByIdAsc(String spocEmail);
}
