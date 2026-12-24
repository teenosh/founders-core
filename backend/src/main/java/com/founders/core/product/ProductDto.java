package com.founders.core.product;

import java.math.BigDecimal;
import java.time.Instant;

public record ProductDto(
    Long id,
    String name,
    String category,
    TrackingType trackingType,
    BigDecimal salePrice,
    Integer quantity,
    Instant created_at
) {
}
