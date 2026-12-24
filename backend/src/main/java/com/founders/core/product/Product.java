package com.founders.core.product;

import jakarta.persistence.*;

import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "products")
public class Product {
    @Id()
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String name;

    @Column(nullable = false, length = 100)
    private String category;

    @Enumerated(EnumType.STRING)
    @Column(name = "tracking_type", nullable = false, length = 20)
    private TrackingType trackingType;

    @Column(name = "sale_price", nullable = false, precision = 12, scale = 2)
    private BigDecimal salePrice;

    @Column()
    private Integer quantity;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    protected Product() {

    }

    public Product(
            String name,
            String category,
            TrackingType trackingType,
            BigDecimal salePrice,
            Integer quantity
    ) {
        this.name = name;
        this.category = category;
        this.trackingType = trackingType;;
        this.salePrice = salePrice;
        this.quantity = quantity;
        this.createdAt = Instant.now();
    }

    public void updateDetails(
            String name,
            String category,
            TrackingType trackingType,
            BigDecimal salePrice,
            Integer quantity
    ) {
        this.name = name;
        this.category = category;
        this.trackingType = trackingType;
        this.salePrice = salePrice;
        this.quantity = quantity;
    }

    public Long getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public String getCategory() {
        return category;
    }

    public TrackingType getTrackingType() {
        return trackingType;
    }

    public BigDecimal getSalePrice() {
        return salePrice;
    }

    public Integer getQuantity() {
        return quantity;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
