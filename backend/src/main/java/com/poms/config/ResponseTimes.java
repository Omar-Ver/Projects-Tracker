package com.poms.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.servlet.HandlerMapping;

import java.io.IOException;
import java.time.Instant;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * How long the server takes to answer, per kind of request ("GET /api/employees/{id}"): the usual time, and the slowest 5% and 1%,
 * which an average hides. Kept in memory only, since the last start, for the newest requests of each kind. A slow one is also written
 * to the log. Neither names who asked, which record, or what was searched for: only the address pattern is kept.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class ResponseTimes extends OncePerRequestFilter {

    private static final Logger log = LoggerFactory.getLogger(ResponseTimes.class);

    static final int SLOW_MS = 2000;
    /** The newest requests kept per kind, and over all of them. */
    static final int KEPT = 500, KEPT_ALL = 5000;
    /** More kinds than the app has: a limit whatever happens. */
    private static final int MAX_KINDS = 600;
    /** Refused, or no such address: under one name, so made-up addresses can't fill the memory. */
    static final String OTHER = "Refused or unknown address";

    /** Times in milliseconds. slowest5: 95 of 100 requests are faster than this (P95); slowest1: 99 of 100 (P99). */
    public record Speed(String request, long count, double usual, double slowest5, double slowest1, double slowest, long overLimit) {}
    public record Report(Instant since, int slowMs, int kept, Speed all, List<Speed> requests) {}

    private static final class Times {
        private final float[] ms;
        private long count, slow;
        Times(int size) { ms = new float[size]; }
        synchronized void add(float t) { ms[(int) (count++ % ms.length)] = t; if (t >= SLOW_MS) slow++; }
        synchronized Speed speed(String name) {
            float[] s = Arrays.copyOf(ms, (int) Math.min(count, ms.length));
            Arrays.sort(s);
            return new Speed(name, count, at(s, 50), at(s, 95), at(s, 99), at(s, 100), slow);
        }
        private static double at(float[] sorted, int percent) {
            if (sorted.length == 0) return 0;
            return Math.round(sorted[Math.max(0, (int) Math.ceil(sorted.length * percent / 100.0) - 1)] * 10) / 10.0;
        }
    }

    private final Instant since = Instant.now();
    private final Times all = new Times(KEPT_ALL);
    private final Map<String, Times> kinds = new ConcurrentHashMap<>();

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) { return !request.getRequestURI().startsWith("/api/"); }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws ServletException, IOException {
        long start = System.nanoTime();
        try {
            chain.doFilter(request, response);
        } finally {
            record(request, response.getStatus(), (System.nanoTime() - start) / 1e6f);
        }
    }

    private void record(HttpServletRequest request, int status, float ms) {
        // the pattern that matched, never the address itself: that holds record numbers and what was searched for
        Object pattern = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        String kind = pattern == null || pattern.toString().contains("**") ? OTHER : request.getMethod() + " " + pattern;
        if (!kinds.containsKey(kind) && kinds.size() >= MAX_KINDS) kind = OTHER;
        kinds.computeIfAbsent(kind, k -> new Times(KEPT)).add(ms);
        all.add(ms);
        if (ms >= SLOW_MS) log.warn("Slow request: {} took {} s (status {})", kind, String.format(java.util.Locale.ROOT, "%.1f", ms / 1000), status);
    }

    /** Slowest first, by the time 95 of 100 requests stay under. */
    public Report report() {
        return new Report(since, SLOW_MS, KEPT, all.speed("All requests"), kinds.entrySet().stream().map(e -> e.getValue().speed(e.getKey()))
                .sorted(Comparator.comparingDouble(Speed::slowest5).reversed().thenComparing(Speed::request)).toList());
    }
}
