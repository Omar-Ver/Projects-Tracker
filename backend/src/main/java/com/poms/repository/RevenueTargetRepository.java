package com.poms.repository;

import com.poms.domain.RevenueTarget;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface RevenueTargetRepository extends JpaRepository<RevenueTarget, Long> {
    List<RevenueTarget> findByYear(int year);
    Optional<RevenueTarget> findByYearAndCurrency(int year, String currency);
}
