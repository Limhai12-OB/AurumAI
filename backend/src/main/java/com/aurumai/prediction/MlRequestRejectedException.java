package com.aurumai.prediction;

/** The ML service understood the request and refused it (invalid parameters or not enough data). */
public class MlRequestRejectedException extends RuntimeException {

    public MlRequestRejectedException(String message) {
        super(message);
    }
}
