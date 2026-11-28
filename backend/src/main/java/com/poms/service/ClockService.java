package com.poms.service;

import com.poms.common.ApiException;
import com.poms.config.AppProperties;
import com.poms.domain.SystemSetting;
import com.poms.repository.SystemSettingRepository;
import com.poms.web.dto.SystemDtos.SystemDateResponse;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;

/**
 * Single source of "today" for the whole application. In demo mode the UI's System Date
 * simulator can override it (persisted in system_settings) so the daily lifecycle job can
 * be exercised without waiting for real days to pass.
 */
@Service
public class ClockService {

    static final String KEY = "simulated_system_date";

    private final SystemSettingRepository settings;
    private final AppProperties props;
    private final Clock clock;
    private volatile LocalDate override;

    @Autowired
    public ClockService(SystemSettingRepository settings, AppProperties props) {
        this(settings, props, Clock.systemDefaultZone());
    }

    ClockService(SystemSettingRepository settings, AppProperties props, Clock clock) {
        this.settings = settings; this.props = props; this.clock = clock;
    }

    @PostConstruct
    void load() {
        if (!simulationAllowed()) { override = null; return; }
        override = settings.findById(KEY).map(SystemSetting::getValue)
                .filter(v -> v != null && !v.isBlank()).map(LocalDate::parse).orElse(null);
    }

    public LocalDate today() { return override != null ? override : realToday(); }

    public LocalDate realToday() { return LocalDate.now(clock); }

    /** Server switch (ALLOW_DATE_SIMULATION) AND the admin's Settings toggle. */
    public boolean simulationAllowed() {
        if (!props.allowDateSimulation()) return false;
        return !"false".equals(settings.findById(SettingsService.DATE_SIMULATION).map(SystemSetting::getValue).orElse(null));
    }

    public SystemDateResponse describe() {
        return new SystemDateResponse(today(), realToday(), override != null, simulationAllowed());
    }

    @Transactional
    public void simulate(LocalDate date) {
        if (!simulationAllowed()) throw ApiException.rule("The System Date simulator is turned off (Settings → System).");
        SystemSetting s = settings.findById(KEY).orElseGet(() -> new SystemSetting(KEY, null));
        s.setValue(date.toString());
        settings.save(s);
        override = date;
    }

    @Transactional
    public void reset() {
        settings.deleteById(KEY);
        override = null;
    }
}
