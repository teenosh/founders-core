package com.founders.core.product;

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

    public Optional<ProductDto> findById(Long id) {
        return productRepository.findById(id)
                .map(this::toDto);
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
    public Optional<ProductDto> update(Long id, CreateProductRequest request) {
        return productRepository.findById(id).map(existing -> {existing.updateDetails(
                request.name(),
                request.category(),
                request.trackingType(),
                request.salePrice(),
                request.quantity()
        );
            return toDto(existing);
        });

    }

    @Transactional
    public Optional<ProductDto> delete(Long id) {
        return productRepository.findById(id)
                .map(existing -> {
                    productRepository.delete(existing);
                    return toDto(existing);
                });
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
