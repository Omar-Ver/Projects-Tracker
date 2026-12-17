package com.poms.security;

import com.poms.common.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Locks a username for 15 minutes after 5 wrong passwords in a row (slows down password guessing). */
@Component
public class LoginAttemptService {

    static final int MAX_FAILURES = 5;
    static final Duration LOCK = Duration.ofMinutes(15);

    private record Attempts(int failures, Instant lockedUntil) {}

    private final Map<String, Attempts> byUser = new ConcurrentHashMap<>();

    public void checkNotLocked(String username) {
        Attempts a = byUser.get(username);
        if (a != null && a.lockedUntil() != null && a.lockedUntil().isAfter(Instant.now())) {
            long minutes = Math.max(1, Duration.between(Instant.now(), a.lockedUntil()).toMinutes() + 1);
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many failed sign-in attempts. Try again in " + minutes + " minute(s) or ask an administrator to reset your password.", null);
        }
    }

    public void failed(String username) {
        byUser.compute(username, (k, a) -> {
            int n = (a == null || (a.lockedUntil() != null && a.lockedUntil().isBefore(Instant.now()))) ? 1 : a.failures() + 1;
            return new Attempts(n, n >= MAX_FAILURES ? Instant.now().plus(LOCK) : null);
        });
    }

    public void succeeded(String username) { byUser.remove(username); }

    /** Forgets the failed attempts and lifts the lock, e.g. when an administrator issues a new password. */
    public void clear(String username) { byUser.remove(username); }
}
