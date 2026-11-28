package com.poms.config;

import com.poms.service.LifecycleService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * "State check on load": before serving any API call, make sure the daily lifecycle job has run
 * for the current (possibly simulated) date. A no-op after the first request of the day.
 */
@Component
public class LifecycleInterceptor implements HandlerInterceptor {

    private final LifecycleService lifecycle;

    public LifecycleInterceptor(LifecycleService lifecycle) { this.lifecycle = lifecycle; }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        lifecycle.ensureCurrent();
        return true;
    }
}
