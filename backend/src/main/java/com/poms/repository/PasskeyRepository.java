package com.poms.repository;

import com.poms.domain.Passkey;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface PasskeyRepository extends JpaRepository<Passkey, Long> {
    List<Passkey> findByUserIdOrderByCreatedAtAsc(Long userId);
    Optional<Passkey> findByCredentialId(String credentialId);
    Optional<Passkey> findByIdAndUserId(Long id, Long userId);
    long deleteByUserId(Long userId);
}
