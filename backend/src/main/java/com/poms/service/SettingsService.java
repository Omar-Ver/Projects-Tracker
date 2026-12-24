package com.poms.service;

import com.poms.common.ApiException;
import com.poms.config.AppProperties;
import com.poms.domain.SystemSetting;
import com.poms.repository.SystemSettingRepository;
import com.poms.web.dto.SettingsDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Company preferences an administrator can change from the Settings page. Stored as key/value rows
 * in {@code system_settings}; every key has a sensible default so a fresh install works immediately.
 */
@Service
public class SettingsService {

    static final String COMPANY_NAME = "company.name";
    static final String COMPANY_ADDRESS = "company.address";
    static final String LEGAL_NAME = "company.legal_name";
    static final String COMPANY_LOGO = "company.logo";
    static final String BRAND_COLOR = "ui.brand_color";
    static final String CURRENCY = "regional.currency";
    static final String LOCALE = "regional.locale";
    static final String EMPLOYEE_ID_PREFIX = "numbering.employee_id_prefix";
    static final String INVOICE_PREFIX = "numbering.invoice_prefix";
    static final String INVOICE_FOOTER = "invoice.footer";
    static final String TALENT_MANDATORY = "talent.assessments_mandatory";
    static final String TALENT_POSITION_DAYS = "talent.position_days";
    static final String TALENT_CANDIDATE_DAYS = "talent.candidate_days";
    /** The time on someone's joining day at which their globe leaves the Talent Pool. */
    static final String TALENT_VANISH_TIME = "talent.vanish_time";
    /** Read directly by ClockService as well. */
    public static final String DATE_SIMULATION = "system.date_simulation";

    public static final List<String> BRAND_COLORS = List.of("advansys", "indigo", "blue", "sky", "teal", "emerald", "violet", "rose", "amber", "slate");
    public static final List<String> LOCALES = List.of("en-US", "en-GB", "en-IN", "en-AE", "ar-EG", "de-DE", "fr-FR", "es-ES");
    private static final Pattern LOGO = Pattern.compile("^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$");

    private final SystemSettingRepository repo;
    private final AppProperties props;
    private final ClockService clock;
    private final AuditService audit;

    public SettingsService(SystemSettingRepository repo, AppProperties props, ClockService clock, AuditService audit) {
        this.repo = repo; this.props = props; this.clock = clock; this.audit = audit;
    }

    // ------------------------------------------------------------------ read

    @Transactional(readOnly = true)
    public SettingsDto get() {
        Map<String, String> s = all();
        return new SettingsDto(
                s.getOrDefault(COMPANY_NAME, "Advansys ESC"),
                s.getOrDefault(COMPANY_ADDRESS, ""),
                s.getOrDefault(COMPANY_LOGO, ""),
                s.getOrDefault(BRAND_COLOR, "advansys"),
                s.getOrDefault(CURRENCY, "EGP"),
                s.getOrDefault(LOCALE, "en-US"),
                s.getOrDefault(EMPLOYEE_ID_PREFIX, props.employeeIdPrefix()),
                s.getOrDefault(INVOICE_PREFIX, "INV-"),
                s.getOrDefault(INVOICE_FOOTER, ""),
                props.allowDateSimulation() && !"false".equals(s.get(DATE_SIMULATION)),
                props.allowDateSimulation(),
                BRAND_COLORS, LOCALES,
                s.getOrDefault(LEGAL_NAME, ""),
                "true".equals(s.get(TALENT_MANDATORY)), number(s.get(TALENT_POSITION_DAYS), 30), number(s.get(TALENT_CANDIDATE_DAYS), 7), s.getOrDefault(TALENT_VANISH_TIME, "09:00"));
    }

    @Transactional(readOnly = true)
    public PublicSettings publicSettings(String festive) {
        SettingsDto s = get();
        return new PublicSettings(s.companyName(), s.logoDataUrl(), s.brandColor(), festive == null ? "" : festive);
    }

    public String currency() { return get().currency(); }
    public String employeeIdPrefix() { return get().employeeIdPrefix(); }
    public String invoicePrefix() { return get().invoicePrefix(); }

    // ------------------------------------------------------------------ write

    @Transactional
    public SettingsDto update(SettingsUpdate u) {
        Map<String, String> errors = new LinkedHashMap<>();
        if (!BRAND_COLORS.contains(u.brandColor())) errors.put("brandColor", "Unknown colour.");
        if (!LOCALES.contains(u.locale())) errors.put("locale", "Unsupported regional format.");
        String logo = u.logoDataUrl() == null ? "" : u.logoDataUrl().trim();
        if (!logo.isEmpty() && !LOGO.matcher(logo).matches())
            errors.put("logoDataUrl", "Upload a PNG, JPG, WEBP or GIF image.");
        try {
            Currency.getInstance(u.currency().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            errors.put("currency", "Unknown currency code.");
        }
        if (u.dateSimulationEnabled() && !props.allowDateSimulation())
            errors.put("dateSimulationEnabled", "The server has ALLOW_DATE_SIMULATION=false, so the simulator can't be turned on here.");
        if (!errors.isEmpty()) throw ApiException.rule("Please fix the highlighted settings.", errors);

        Map<String, String> next = new LinkedHashMap<>();
        next.put(COMPANY_NAME, u.companyName().trim());
        // older clients that don't send the legal name keep the stored one
        next.put(LEGAL_NAME, u.legalName() == null ? all().getOrDefault(LEGAL_NAME, "") : u.legalName().trim());
        next.put(COMPANY_ADDRESS, u.companyAddress() == null ? "" : u.companyAddress().trim());
        next.put(COMPANY_LOGO, logo);
        next.put(BRAND_COLOR, u.brandColor());
        next.put(CURRENCY, u.currency().toUpperCase(Locale.ROOT));
        next.put(LOCALE, u.locale());
        next.put(EMPLOYEE_ID_PREFIX, u.employeeIdPrefix().toUpperCase(Locale.ROOT));
        next.put(INVOICE_PREFIX, u.invoicePrefix().toUpperCase(Locale.ROOT));
        next.put(INVOICE_FOOTER, u.invoiceFooter() == null ? "" : u.invoiceFooter().trim());
        next.put(DATE_SIMULATION, String.valueOf(u.dateSimulationEnabled()));
        if (u.talentMandatory() != null) next.put(TALENT_MANDATORY, String.valueOf(u.talentMandatory()));
        if (u.talentPositionDays() != null) next.put(TALENT_POSITION_DAYS, String.valueOf(u.talentPositionDays()));
        if (u.talentCandidateDays() != null) next.put(TALENT_CANDIDATE_DAYS, String.valueOf(u.talentCandidateDays()));
        if (u.talentVanishTime() != null) next.put(TALENT_VANISH_TIME, u.talentVanishTime());

        Map<String, String> before = all();
        List<String> changed = new ArrayList<>();
        next.forEach((k, v) -> {
            if (!Objects.equals(before.get(k), v)) {
                SystemSetting row = repo.findById(k).orElseGet(() -> new SystemSetting(k, null));
                row.setValue(v);
                repo.save(row);
                changed.add(k.equals(COMPANY_LOGO) ? "company.logo" : k + "=" + abbreviate(v));
            }
        });
        if (!u.dateSimulationEnabled()) clock.resetEveryone();
        if (!changed.isEmpty()) audit.record("SETTINGS_UPDATED", "Settings", null, String.join("; ", changed));
        return get();
    }

    private Map<String, String> all() {
        return repo.findAll().stream().filter(s -> s.getValue() != null)
                .collect(Collectors.toMap(SystemSetting::getKey, SystemSetting::getValue));
    }

    private static int number(String v, int otherwise) {
        try { return v == null ? otherwise : Integer.parseInt(v); } catch (NumberFormatException e) { return otherwise; }
    }

    private static String abbreviate(String v) {
        String one = v.replaceAll("\\s+", " ");
        return one.length() > 60 ? one.substring(0, 57) + "..." : one;
    }
}
