package com.founders.core.product;

import com.founders.core.common.ResourceNotFoundException;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;

@Service
@Transactional(readOnly = true)
public class ProductService {

    private final ProductRepository productRepository;

    public ProductService(ProductRepository productRepository) {
        this.productRepository = productRepository;
    }

    public List<ProductDto> findAll(String category, TrackingType trackingType) {
        Sort sort = Sort.by("id");
        List<Product> products;

        if (category == null || category.isBlank()) {
            if (trackingType == null) {
                products = productRepository.findAll(sort);
            } else {
                products = productRepository.findByTrackingType(trackingType, sort);
            }
        } else if (trackingType == null){
            products = productRepository.findByCategoryIgnoreCase(category.trim(), sort);
        } else {
            products = productRepository.findByCategoryIgnoreCaseAndTrackingType(category.trim(), trackingType, sort);
        }

        return products.stream()
                .map(this::toDto)
                .toList();
    }

    public ProductDto findById(Long id) {
        Product product = productRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Товар с id=" + id + " не найден"));
        return toDto(product);
    }


    @Transactional
    public ProductDto create(CreateProductRequest request) {
        Product product = new Product(
                request.name(),
                request.category(),
                request.trackingType(),
                request.salePrice(),
                request.quantity()
        );

        Product saved = productRepository.save(product);
        return toDto(saved);
    }

    @Transactional
    public ProductDto update(Long id, CreateProductRequest request) {
        Product existing = productRepository.findById(id)
                        .orElseThrow(() -> new ResourceNotFoundException("Товар с id=" + id + " не найден"));

        existing.updateDetails(
                request.name(),
                request.category(),
                request.trackingType(),
                request.salePrice(),
                request.quantity()
        );

        return toDto(existing);
    }

    @Transactional
    public ProductDto delete(Long id) {
        Product existing = productRepository.findById(id)
                        .orElseThrow(() -> new ResourceNotFoundException("Товар с id=" + id + " не найден"));

        productRepository.delete(existing);
        return toDto(existing);

    }


    private ProductDto toDto(Product product){
        return new ProductDto(
                product.getId(),
                product.getName(),
                product.getCategory(),
                product.getTrackingType(),
                product.getSalePrice(),
                product.getQuantity(),
                product.getCreatedAt()
        );
    }


}
