package com.founders.core.product;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.AssertTrue;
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
        BigDecimal salePrice,

        @PositiveOrZero(message = "Количество не может быть отрицательным")
        Integer quantity

) {
        @AssertTrue(message = "Для BULK укажите quantity, для SERIALIZED должно быть null")
        @JsonIgnore
        public boolean isQuantityValidForTrackingType() {
                if (trackingType == null) {
                        return true;
                }
                return switch (trackingType) {
                    case BULK -> quantity != null;
                    case SERIALIZED -> quantity == null;
                };
        }
}
