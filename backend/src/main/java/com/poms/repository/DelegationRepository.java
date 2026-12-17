package com.poms.repository;

import com.poms.domain.Delegation;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface DelegationRepository extends JpaRepository<Delegation, Long> {
    List<Delegation> findByDelegateIdOrderByStartDateDesc(Long delegateId);
    List<Delegation> findByDelegatorIdOrderByStartDateDesc(Long delegatorId);
    List<Delegation> findAllByOrderByStartDateDescIdDesc();
}
