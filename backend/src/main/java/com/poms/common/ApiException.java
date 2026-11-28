package com.poms.common;

import org.springframework.http.HttpStatus;

import java.util.Map;

/** Base class for errors that map to a clean JSON error response. */
public class ApiException extends RuntimeException {
    private final HttpStatus status;
    private final Map<String, String> fieldErrors;

    public ApiException(HttpStatus status, String message, Map<String, String> fieldErrors) {
        super(message);
        this.status = status;
        this.fieldErrors = fieldErrors == null ? Map.of() : Map.copyOf(fieldErrors);
    }

    public HttpStatus getStatus() { return status; }
    public Map<String, String> getFieldErrors() { return fieldErrors; }

    public static ApiException notFound(String message) {
        return new ApiException(HttpStatus.NOT_FOUND, message, null);
    }

    /** 409 - uniqueness conflicts (duplicate Employee ID / email / phone / PO number). */
    public static ApiException conflict(String message, Map<String, String> fieldErrors) {
        return new ApiException(HttpStatus.CONFLICT, message, fieldErrors);
    }

    /** 422 - request is well-formed but violates a business rule (e.g. no free slot on a line item). */
    public static ApiException rule(String message, Map<String, String> fieldErrors) {
        return new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, message, fieldErrors);
    }

    public static ApiException rule(String message) { return rule(message, null); }
}
