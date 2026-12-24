package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.SystemSetting;
import com.poms.repository.SystemSettingRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.Month;
import java.time.chrono.HijrahDate;
import java.time.temporal.ChronoField;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * The festive looks of users' profile pages (Christmas, Ramadan, …). Each is off unless an administrator turns it on:
 * <ul>
 *   <li>OFF: never.</li>
 *   <li>its yearly mode: every year on its own (Christmas: DECEMBER, 1 to 31 December; Halloween: OCTOBER; Ramadan: RAMADAN, the
 *       month of Ramadan in the Umm al-Qura Hijri calendar).</li>
 *   <li>SCHEDULED: between two dates the administrator picks (both included).</li>
 * </ul>
 * When two are on the same day, a scheduled one wins over a yearly one; otherwise the first in {@link Festive}.
 * "Today" is the app's date (ClockService), so the System Date simulator can preview it.
 * <p>To add a festive design: add it to {@link Festive}, then its scene on the front end (components/festives).
 */
@Service
public class SeasonThemeService {

    /** The festive designs, in the order they are listed and win ties. */
    public enum Festive {
        CHRISTMAS("christmas", "Christmas", "DECEMBER", "Every December", "On from 1 to 31 December each year, by itself."),
        RAMADAN("ramadan", "Ramadan", "RAMADAN", "Every Ramadan",
                "On for the whole month of Ramadan each year, by itself (Umm al-Qura calendar; it may differ by a day from the local moon sighting, so use Scheduled for exact days)."),
        HALLOWEEN("halloween", "Halloween", "OCTOBER", "Every October", "On from 1 to 31 October each year, by itself.", "grove", "road", "lake");

        public final String key, title, yearlyMode, yearlyLabel, yearlyHint;
        /** The looks each user can choose between (none: the design has one look); the first is what they get until they pick. */
        public final List<String> styles;
        Festive(String key, String title, String yearlyMode, String yearlyLabel, String yearlyHint, String... styles) {
            this.styles = List.of(styles);
            this.key = key; this.title = title; this.yearlyMode = yearlyMode; this.yearlyLabel = yearlyLabel; this.yearlyHint = yearlyHint;
        }

        String setting(String what) { return "season." + key + "." + what; }

        /** This year's (or, once it has passed, next year's) yearly days. */
        LocalDate[] yearly(LocalDate today) {
            return switch (this) {
                case CHRISTMAS -> new LocalDate[] { LocalDate.of(today.getYear(), 12, 1), LocalDate.of(today.getYear(), 12, 31) };
                case HALLOWEEN -> new LocalDate[] { LocalDate.of(today.getYear(), 10, 1), LocalDate.of(today.getYear(), 10, 31) };
                case RAMADAN -> {
                    int y = HijrahDate.from(today).get(ChronoField.YEAR);
                    LocalDate[] r = ramadan(y);
                    yield today.isAfter(r[1]) ? ramadan(y + 1) : r;
                }
            };
        }

        boolean inYearly(LocalDate today) {
            return switch (this) {
                case CHRISTMAS -> today.getMonth() == Month.DECEMBER;
                case HALLOWEEN -> today.getMonth() == Month.OCTOBER;
                case RAMADAN -> HijrahDate.from(today).get(ChronoField.MONTH_OF_YEAR) == 9;
            };
        }

        private static LocalDate[] ramadan(int hijriYear) {
            HijrahDate first = HijrahDate.of(hijriYear, 9, 1);
            return new LocalDate[] { LocalDate.from(first), LocalDate.from(first.plus(first.lengthOfMonth() - 1, java.time.temporal.ChronoUnit.DAYS)) };
        }

        public static Festive of(String key) {
            return Arrays.stream(values()).filter(f -> f.key.equalsIgnoreCase(Objects.requireNonNullElse(key, "").trim())).findFirst()
                    .orElseThrow(() -> new ApiException(org.springframework.http.HttpStatus.NOT_FOUND, "No such festive design.", Map.of()));
        }
    }

    /**
     * One festive design's switch. mode: OFF, the yearly mode or SCHEDULED; yearlyFrom/yearlyTo: the days its yearly mode
     * covers this year (or next, once passed); activeNow: whether it is on today; shownNow: whether profile pages wear it
     * today (on, and no other design wins the day).
     */
    public record SeasonTheme(String key, String title, String mode, String yearlyMode, String yearlyLabel, String yearlyHint,
                              LocalDate from, LocalDate to, LocalDate yearlyFrom, LocalDate yearlyTo,
                              boolean activeNow, boolean shownNow, LocalDate today) {}
    public record SeasonThemeUpdate(String mode, LocalDate from, LocalDate to) {}

    private final SystemSettingRepository settings;
    private final ClockService clock;
    private final AuditService audit;

    public SeasonThemeService(SystemSettingRepository settings, ClockService clock, AuditService audit) {
        this.settings = settings; this.clock = clock; this.audit = audit;
    }

    /** Every festive design, in order. */
    @Transactional(readOnly = true)
    public List<SeasonTheme> all() {
        LocalDate today = clock.today();
        Festive shown = shown(today);
        return Arrays.stream(Festive.values()).map(f -> theme(f, today, shown)).toList();
    }

    @Transactional(readOnly = true)
    public SeasonTheme get(Festive f) {
        LocalDate today = clock.today();
        return theme(f, today, shown(today));
    }

    /** The Christmas switch (the original /api/settings/season). */
    @Transactional(readOnly = true)
    public SeasonTheme get() { return get(Festive.CHRISTMAS); }

    /** The key of the design profile pages wear today, or null. */
    @Transactional(readOnly = true)
    public String shownKey() {
        Festive f = shown(clock.today());
        return f == null ? null : f.key;
    }

    /** The season's year, the same across New Year (December 2026 and January 2027 are both 2026). */
    public int seasonYear() { return clock.today().minusMonths(6).getYear(); }

    @Transactional(readOnly = true)
    public boolean activeNow() { return shownKey() != null; }

    private SeasonTheme theme(Festive f, LocalDate today, Festive shown) {
        String mode = mode(f);
        LocalDate[] y = f.yearly(today);
        return new SeasonTheme(f.key, f.title, mode, f.yearlyMode, f.yearlyLabel, f.yearlyHint, date(f.setting("from")), date(f.setting("to")),
                y[0], y[1], active(f, today), f == shown, today);
    }

    /** Scheduled designs win the day over yearly ones; then the first in order. */
    private Festive shown(LocalDate today) {
        Festive yearly = null;
        for (Festive f : Festive.values()) {
            if (!active(f, today)) continue;
            if ("SCHEDULED".equals(mode(f))) return f;
            if (yearly == null) yearly = f;
        }
        return yearly;
    }

    private boolean active(Festive f, LocalDate today) {
        return active(f, mode(f), date(f.setting("from")), date(f.setting("to")), today);
    }

    static boolean active(Festive f, String mode, LocalDate from, LocalDate to, LocalDate today) {
        if ("SCHEDULED".equals(mode)) return from != null && to != null && !today.isBefore(from) && !today.isAfter(to);
        return f.yearlyMode.equals(mode) && f.inYearly(today);
    }

    @Transactional
    public SeasonTheme update(SeasonThemeUpdate u) { return update(Festive.CHRISTMAS, u); }

    @Transactional
    public SeasonTheme update(Festive f, SeasonThemeUpdate u) {
        String mode = Objects.requireNonNullElse(u.mode(), "").trim().toUpperCase();
        if (!List.of("OFF", f.yearlyMode, "SCHEDULED").contains(mode))
            throw ApiException.rule("Pick Off, " + f.yearlyLabel + " or Scheduled.", Map.of("mode", "Unknown choice."));
        Map<String, String> errors = new LinkedHashMap<>();
        if (mode.equals("SCHEDULED")) {
            if (u.from() == null) errors.put("from", "Pick the first day.");
            if (u.to() == null) errors.put("to", "Pick the last day.");
            if (u.from() != null && u.to() != null && u.to().isBefore(u.from())) errors.put("to", "The last day can't be before the first.");
            if (u.from() != null && u.to() != null && u.to().isAfter(u.from().plusDays(92))) errors.put("to", "Keep it to a season: at most three months.");
        }
        if (!errors.isEmpty()) throw ApiException.rule("Please fix the festive theme dates.", errors);
        SeasonTheme before = get(f);
        put(f.setting("mode"), mode);
        // the dates are kept when switching away from Scheduled, so switching back restores them
        if (mode.equals("SCHEDULED")) { put(f.setting("from"), u.from().toString()); put(f.setting("to"), u.to().toString()); }
        SeasonTheme after = get(f);
        if (!before.mode().equals(after.mode()) || !Objects.equals(before.from(), after.from()) || !Objects.equals(before.to(), after.to()))
            audit.record("SETTINGS_UPDATED", "Settings", null, "Festive profile theme (" + f.title + "): " + describe(f, after));
        return after;
    }

    private static String describe(Festive f, SeasonTheme t) {
        if (t.mode().equals("OFF")) return "off";
        if (t.mode().equals("SCHEDULED")) return "scheduled " + t.from() + " to " + t.to();
        return f.yearlyLabel.toLowerCase();
    }

    private String mode(Festive f) {
        String v = value(f.setting("mode"));
        return v != null && List.of("OFF", f.yearlyMode, "SCHEDULED").contains(v) ? v
                : f == Festive.HALLOWEEN ? f.yearlyMode : "OFF";   // until an administrator says otherwise, Halloween is on every October
    }

    private LocalDate date(String key) {
        String v = value(key);
        try { return v == null || v.isBlank() ? null : LocalDate.parse(v); } catch (RuntimeException e) { return null; }
    }

    /** From one read of all the festive settings (see ReadOnce), instead of one per setting. */
    private String value(String key) {
        for (SystemSetting s : settings.findFestive()) if (s.getKey().equals(key)) return s.getValue();
        return null;
    }

    private void put(String key, String value) {
        SystemSetting row = settings.findById(key).orElseGet(() -> new SystemSetting(key, null));
        row.setValue(value);
        settings.save(row);
    }
}
