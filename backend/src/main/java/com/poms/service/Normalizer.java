package com.poms.service;

import java.util.Locale;

/**
 * Canonical forms used for duplicate detection. The UNIQUE indexes are on the normalized
 * columns, so "John.Doe@Mail.com " and "john.doe@mail.com" collide, as do
 * "+1 (555) 010-2030" and "+15550102030".
 */
public final class Normalizer {
    private Normalizer() {}

    public static String email(String raw) {
        return raw == null ? null : raw.trim().toLowerCase(Locale.ROOT);
    }

    /** Keeps digits only; a leading '+' (international prefix) is preserved. "00" prefix is treated as '+'.
     *  Egyptian mobiles are the same with and without +20. */
    public static String phone(String raw) {
        if (raw == null) return null;
        String known = Phones.canonical(raw);
        if (known != null) return known.replace(" ", "");
        String trimmed = raw.trim();
        String digits = trimmed.replaceAll("\\D", "");
        if (trimmed.startsWith("+")) return "+" + digits;
        if (digits.startsWith("00") && digits.length() > 10) return "+" + digits.substring(2);
        return digits;
    }

    public static String employeeId(String raw) {
        return raw == null ? null : raw.trim().toUpperCase(Locale.ROOT);
    }

    public static boolean isBlank(String s) { return s == null || s.isBlank(); }
}
