package com.founders.core.product;

import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

public interface ProductRepository extends JpaRepository<Product, Long> {

    List<Product> findByCategoryIgnoreCase(String category, Sort sort);

    List<Product> findByTrackingType(TrackingType trackingType, Sort sort);

    List<Product> findByCategoryIgnoreCaseAndTrackingType(String category, TrackingType trackingType, Sort sort);
}
