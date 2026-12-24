package com.poms.repository;

import com.poms.domain.TalentFarewell;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface TalentFarewellRepository extends JpaRepository<TalentFarewell, TalentFarewell.Key> {
    List<TalentFarewell> findByUserId(Long userId);
}
