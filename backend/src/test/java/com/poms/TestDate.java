package com.poms;

import com.poms.service.ClockService;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;

/** Lets days pass for the whole app in a test (the simulator in the top bar only moves the date for one user). */
final class TestDate {
    private TestDate() {}

    static void set(ClockService clock, LocalDate day) {
        ZoneId zone = ZoneId.systemDefault();
        ReflectionTestUtils.setField(clock, "clock", Clock.fixed(day.atTime(12, 0).atZone(zone).toInstant(), zone));
    }

    static void reset(ClockService clock) { ReflectionTestUtils.setField(clock, "clock", Clock.systemDefaultZone()); }
}
