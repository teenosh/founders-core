package com.founders.core.product;

import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;

public record CreateProductRequest(
        @NotBlank(message = "Название обязательно")
        @Size(max = 255, message = "Название не длиннее 255 символов")
        String name,

        @NotBlank(message = "Категория обязательна")
        @Size(max = 100, message = "Категория не длиннее 100 символов")
        String category,

        @NotNull(message = "Укажите тип учёта: BULK или SERIALIZED")
        TrackingType trackingType,

        @NotNull(message = "Цена обязательна")
        @PositiveOrZero(message = "Цена не может быть отрицательной")
        @Digits(integer = 10, fraction = 2, message = "Цена: до 10 цифр до запятой и до 2 после")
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
