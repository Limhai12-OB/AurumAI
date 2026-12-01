package com.aurumai.prediction;

/** The ML service could not be reached, timed out, or returned something unusable. */
public class MlServiceException extends RuntimeException {

    public MlServiceException(String message, Throwable cause) {
        super(message, cause);
    }
}
