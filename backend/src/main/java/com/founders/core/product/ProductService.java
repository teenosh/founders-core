package com.founders.core.product;

import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

@Service
public class ProductService {

    private final Map<Long, ProductDto> storage = new ConcurrentHashMap<>();
    private final AtomicLong idSequence = new AtomicLong(1);

    public ProductService() {
        create(new CreateProductRequest(
                "Arctic MX-4 (4g)",
                "Термопаста",
                TrackingType.BULK,
                new BigDecimal("10.00")
        ));
        create(new CreateProductRequest(
                "RTX 4070 ASUS Dual",
                "Видеокарта",
                TrackingType.SERIALIZED,
                new BigDecimal("550.00")
        ));
    }

    public List<ProductDto> findAll() {
        return List.copyOf(storage.values());
    }

    public Optional<ProductDto> findById(Long id) {
        return Optional.ofNullable(storage.get(id));
    }

    public ProductDto create(CreateProductRequest request) {
        Long id = idSequence.getAndIncrement();
        ProductDto product = new ProductDto(
                id,
                request.name(),
                request.category(),
                request.trackingType(),
                request.salePrice()
        );

        storage.put(id, product);
        return  product;
    }

    public Optional<ProductDto> update(Long id, CreateProductRequest request) {
        ProductDto updated = storage.computeIfPresent(id, (existingId, existing) -> new ProductDto(
                id,
                request.name(),
                request.category(),
                request.trackingType(),
                request.salePrice()
        ));
        return Optional.ofNullable(updated);
    }

    public Optional<ProductDto> delete(Long id) {
        return Optional.ofNullable(storage.remove(id));
    }

}
