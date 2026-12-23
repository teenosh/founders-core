package com.founders.core.product;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;

import java.math.BigDecimal;

public record CreateProductRequest(
        @NotBlank(message = "Название обязательно")
        String name,

        @NotBlank(message = "Категория обязательна")
        String category,

        @NotNull(message = "Укажите тип учёта: BULK или SERIALIZED")
        TrackingType trackingType,

        @NotNull(message = "Цена обязательна")
        @PositiveOrZero(message = "Цена не может быть отрицательной")
        BigDecimal salePrice
) {
}
