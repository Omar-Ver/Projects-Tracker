package com.poms.service;

import com.poms.common.ApiException;
import com.poms.config.AppProperties;
import com.poms.domain.SystemSetting;
import com.poms.repository.SystemSettingRepository;
import com.poms.web.dto.SystemDtos.SystemDateResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.LocalDate;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * Single source of "today" for the whole application. In demo mode someone can move the date in the top bar for
 * themselves: their own requests then see that day ({@link com.poms.security.SimulatedDateFilter}); everyone else, and the
 * daily job, stay on the real one. Kept until they go back to today, sign out or the server restarts.
 */
@Service
public class ClockService {

    private final SystemSettingRepository settings;
    private final AppProperties props;
    private final Clock clock;
    /** By username: the day they are looking at. */
    private final Map<String, LocalDate> simulated = new ConcurrentHashMap<>();
    /** The day the current request is worked out for. */
    private final ThreadLocal<LocalDate> viewing = new ThreadLocal<>();

    @Autowired
    public ClockService(SystemSettingRepository settings, AppProperties props) {
        this(settings, props, Clock.systemDefaultZone());
    }

    ClockService(SystemSettingRepository settings, AppProperties props, Clock clock) {
        this.settings = settings; this.props = props; this.clock = clock;
    }

    public LocalDate today() { LocalDate d = viewing.get(); return d != null ? d : realToday(); }

    public LocalDate realToday() { return LocalDate.now(clock); }

    /** Is the current request worked out for a simulated day? */
    public boolean isViewing() { return viewing.get() != null; }

    /** Do this as if today were that day. */
    <T> T viewing(LocalDate date, Supplier<T> work) {
        LocalDate before = viewing.get();
        viewing.set(date);
        try { return work.get(); } finally { if (before == null) viewing.remove(); else viewing.set(before); }
    }

    /** Server switch (ALLOW_DATE_SIMULATION) AND the admin's Settings toggle. */
    public boolean simulationAllowed() {
        if (!props.allowDateSimulation()) return false;
        return !"false".equals(settings.findById(SettingsService.DATE_SIMULATION).map(SystemSetting::getValue).orElse(null));
    }

    /** The day this user moved to; null = the real one. */
    public LocalDate simulatedBy(String user) {
        LocalDate d = simulated.get(user);
        return d == null || !simulationAllowed() ? null : d;
    }

    /** As the signed-in user sees it. */
    public SystemDateResponse describe() {
        LocalDate mine = simulatedBy(AuditService.currentUser());
        return new SystemDateResponse(mine != null ? mine : realToday(), realToday(), mine != null, simulationAllowed());
    }

    public void simulate(String user, LocalDate date) {
        if (!simulationAllowed()) throw ApiException.rule("The System Date simulator is turned off (Settings → System).");
        if (date.equals(realToday())) simulated.remove(user); else simulated.put(user, date);
    }

    public void reset(String user) { simulated.remove(user); }

    /** The simulator was turned off. */
    public void resetEveryone() { simulated.clear(); }
}
