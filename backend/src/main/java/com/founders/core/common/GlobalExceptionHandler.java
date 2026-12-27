package com.founders.core.common;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.FieldError;
import org.springframework.validation.ObjectError;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import javax.xml.crypto.Data;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    // Пост 3: Ошибки аннотаций @Valid (@NotBlank, @NotNull, @Size, @Digits, @AssertTrue...)
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiError> handleValidation(MethodArgumentNotValidException ex) {
        Map<String, String> errors = new LinkedHashMap<>();

        for (FieldError error: ex.getBindingResult().getFieldErrors()) {
            String msg = error.getDefaultMessage() != null ? error.getDefaultMessage() : "Неккоректное значение";
            errors.putIfAbsent(error.getField(), msg);
        }
        for (ObjectError error: ex.getBindingResult().getGlobalErrors()) {
            String msg = error.getDefaultMessage() != null ? error.getDefaultMessage() : "Ошибка валидаций";
            errors.putIfAbsent(error.getObjectName(), msg);
        }

        return buildResponse(HttpStatus.BAD_REQUEST, "Ошибка валидаций данных", errors);
    }

    // Пост 2: битый JSON, текст вместо числа, 1.5 вместо целого, неверное значение enum
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ApiError> handleUnreadableJson(HttpMessageNotReadableException ex) {
        log.warn("Unreadable HTTP message: {}", ex.getMostSpecificCause().getMessage());
        return buildResponse(
                HttpStatus.BAD_REQUEST,
                "Неверный формат JSON или недопустимое значение поля",
                Map.of()
        );
    }

    // Пост 1: неверный тип в URL (/api/products/abc) или в @RequestParam (?trackingType=WRONG)
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ApiError> handleTypeMismatch(MethodArgumentTypeMismatchException ex) {
        Map<String, String> errors = Map.of(
                ex.getName(),
                "Недопустимое значение параметра: " + ex.getValue()
        );
        return buildResponse(HttpStatus.BAD_REQUEST, "Неккоректный параметр запроса", errors);
    }

    // Пост 4: не найдена сущность по id
    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<ApiError> handleNotFound(ResourceNotFoundException ex) {
        return buildResponse(HttpStatus.NOT_FOUND, ex.getMessage(), Map.of());
    }

    // Несуществующий URL (чтобы не попадал в handleUnexpected и не превращался в 500)
    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiError> handleNoResource(NoResourceFoundException ex) {
        return buildResponse(HttpStatus.NOT_FOUND, "Маршрут не найден", Map.of());
    }

    // Пост 4: сработало ограничение самой БД (CHECK, UNIQUE, FOREIGN KEY)
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ApiError> handleDataIntegrity(DataIntegrityViolationException ex) {
        log.warn("Database integrity violation: {}", ex.getMostSpecificCause().getMessage());
        return buildResponse(
                HttpStatus.CONFLICT,
                "Операция нарушает ограничения данных",
                Map.of()
        );
    }

    // Пост 4 (страховка): всё остальное — только в лог, наружу ничего лишнего
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> handleUnexpected(Exception ex) {
        log.error("Unexpected error", ex);
        return buildResponse(
                HttpStatus.INTERNAL_SERVER_ERROR,
                "Внутренняя ошибка сервера",
                Map.of()
        );
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<ApiError> handleMethodNotSupported(HttpRequestMethodNotSupportedException ex) {
        return buildResponse(
                HttpStatus.METHOD_NOT_ALLOWED,
                "Метод " + ex.getMethod() + " не поддерживается для этого адреса",
                Map.of()
        );
    }

    private ResponseEntity<ApiError> buildResponse(
            HttpStatus status,
            String message,
            Map<String, String> errors
    ) {
        ApiError body = new ApiError(status.value(), message, errors, Instant.now());
        return ResponseEntity.status(status).body(body);
    }

}
