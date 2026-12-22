package com.poms.repository;

import com.poms.domain.ClientLogo;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ClientLogoRepository extends JpaRepository<ClientLogo, Long> {
    void deleteByClientId(Long clientId);
}
