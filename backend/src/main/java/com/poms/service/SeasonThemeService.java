package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.SystemSetting;
import com.poms.repository.SystemSettingRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.Month;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

/**
 * The festive (Christmas) look of users' profile pages. Off unless an administrator turns it on:
 * <ul>
 *   <li>OFF: never.</li>
 *   <li>DECEMBER: every December, on its own (from 1 to 31 December each year).</li>
 *   <li>SCHEDULED: between two dates the administrator picks (both included).</li>
 * </ul>
 * "Today" is the app's date (ClockService), so the System Date simulator can preview it.
 */
@Service
public class SeasonThemeService {

    static final String MODE = "season.christmas.mode";
    static final String FROM = "season.christmas.from";
    static final String TO = "season.christmas.to";

    public enum Mode { OFF, DECEMBER, SCHEDULED }

    /** activeNow: whether profile pages wear it today. */
    public record SeasonTheme(String mode, LocalDate from, LocalDate to, boolean activeNow, LocalDate today) {}
    public record SeasonThemeUpdate(String mode, LocalDate from, LocalDate to) {}

    private final SystemSettingRepository settings;
    private final ClockService clock;
    private final AuditService audit;

    public SeasonThemeService(SystemSettingRepository settings, ClockService clock, AuditService audit) {
        this.settings = settings; this.clock = clock; this.audit = audit;
    }

    @Transactional(readOnly = true)
    public SeasonTheme get() {
        Mode mode = mode();
        LocalDate from = date(FROM), to = date(TO);
        LocalDate today = clock.today();
        return new SeasonTheme(mode.name(), from, to, active(mode, from, to, today), today);
    }

    @Transactional(readOnly = true)
    public boolean activeNow() { return get().activeNow(); }

    static boolean active(Mode mode, LocalDate from, LocalDate to, LocalDate today) {
        return switch (mode) {
            case OFF -> false;
            case DECEMBER -> today.getMonth() == Month.DECEMBER;
            case SCHEDULED -> from != null && to != null && !today.isBefore(from) && !today.isAfter(to);
        };
    }

    @Transactional
    public SeasonTheme update(SeasonThemeUpdate u) {
        Mode mode;
        try {
            mode = Mode.valueOf(Objects.requireNonNullElse(u.mode(), "").trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            throw ApiException.rule("Pick Off, Every December or Scheduled.", Map.of("mode", "Unknown choice."));
        }
        Map<String, String> errors = new LinkedHashMap<>();
        if (mode == Mode.SCHEDULED) {
            if (u.from() == null) errors.put("from", "Pick the first day.");
            if (u.to() == null) errors.put("to", "Pick the last day.");
            if (u.from() != null && u.to() != null && u.to().isBefore(u.from())) errors.put("to", "The last day can't be before the first.");
            if (u.from() != null && u.to() != null && u.to().isAfter(u.from().plusDays(92))) errors.put("to", "Keep it to a season: at most three months.");
        }
        if (!errors.isEmpty()) throw ApiException.rule("Please fix the festive theme dates.", errors);
        SeasonTheme before = get();
        put(MODE, mode.name());
        // the dates are kept when switching away from Scheduled, so switching back restores them
        if (mode == Mode.SCHEDULED) { put(FROM, u.from().toString()); put(TO, u.to().toString()); }
        SeasonTheme after = get();
        if (!before.mode().equals(after.mode()) || !Objects.equals(before.from(), after.from()) || !Objects.equals(before.to(), after.to()))
            audit.record("SETTINGS_UPDATED", "Settings", null, "Festive profile theme: " + describe(after));
        return after;
    }

    private static String describe(SeasonTheme t) {
        return switch (Mode.valueOf(t.mode())) {
            case OFF -> "off";
            case DECEMBER -> "every December";
            case SCHEDULED -> "scheduled " + t.from() + " to " + t.to();
        };
    }

    private Mode mode() {
        String v = settings.findById(MODE).map(SystemSetting::getValue).orElse(null);
        try { return v == null ? Mode.OFF : Mode.valueOf(v); } catch (IllegalArgumentException e) { return Mode.OFF; }
    }

    private LocalDate date(String key) {
        String v = settings.findById(key).map(SystemSetting::getValue).orElse(null);
        try { return v == null || v.isBlank() ? null : LocalDate.parse(v); } catch (RuntimeException e) { return null; }
    }

    private void put(String key, String value) {
        SystemSetting row = settings.findById(key).orElseGet(() -> new SystemSetting(key, null));
        row.setValue(value);
        settings.save(row);
    }
}
