package com.poms.repository;

import com.poms.domain.PoLineItem;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PoLineItemRepository extends JpaRepository<PoLineItem, Long> {
}
