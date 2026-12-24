package com.poms.service;

import com.poms.common.ApiException;

import java.util.Map;
import java.util.Set;

/** Phone numbers are kept as "+country number", e.g. "+20 1012345678". The page's list of countries is in lib/phone.js. */
public final class Phones {
    private Phones() {}

    /** Every country calling code (none is the beginning of another). */
    private static final Set<String> CODES = Set.of((
            "1 7 20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98 "
            + "211 212 213 216 218 220 221 222 223 224 225 226 227 228 229 230 231 232 233 234 235 236 237 238 239 240 241 242 243 244 245 246 248 249 "
            + "250 251 252 253 254 255 256 257 258 260 261 262 263 264 265 266 267 268 269 290 291 297 298 299 350 351 352 353 354 355 356 357 358 359 "
            + "370 371 372 373 374 375 376 377 378 380 381 382 383 385 386 387 389 420 421 423 500 501 502 503 504 505 506 507 508 509 590 591 592 593 "
            + "594 595 596 597 598 599 670 672 673 674 675 676 677 678 679 680 681 682 683 685 686 687 688 689 690 691 692 850 852 853 855 856 880 886 "
            + "960 961 962 963 964 965 966 967 968 970 971 972 973 974 975 976 977 992 993 994 995 996 998").split(" "));
    /** Where a 0 at the start belongs to the number itself. */
    private static final Set<String> KEEPS_ZERO = Set.of("39", "225", "241", "242", "378");
    private static final String EGYPT_MOBILE = "(?:20)?0?1[0125]\\d{8}";

    /** "+20 1012345678", or null when the country can't be told. An Egyptian mobile is known without its code. */
    public static String canonical(String raw) {
        if (raw == null || !raw.matches("[+0-9()\\-\\s.]+")) return null;
        String d = raw.replaceAll("\\D", "");
        boolean withCode = raw.replaceAll("[\\s(]", "").startsWith("+");
        if (!withCode && d.startsWith("00")) { withCode = true; d = d.substring(2); }
        if (!withCode) return d.matches(EGYPT_MOBILE) ? "+20 " + d.substring(d.length() - 10) : null;
        for (int n = 1; n <= 3 && n < d.length(); n++) {
            String code = d.substring(0, n);
            if (!CODES.contains(code)) continue;
            String number = d.substring(n);
            if (!KEEPS_ZERO.contains(code)) number = number.replaceFirst("^0", "");
            int all = n + number.length();
            return all < 7 || all > 15 ? null : "+" + code + " " + number;
        }
        return null;
    }

    /** What to store for a number someone typed: one with its country, or the one already there, left as it was. */
    public static String entered(String before, String raw) {
        if (raw == null || raw.isBlank()) return null;
        String c = canonical(raw);
        if (c != null) return c;
        if (raw.trim().equals(before)) return before;
        throw ApiException.rule("Invalid phone number.", Map.of("phone", "Choose the country code, then type one phone number."));
    }

    /** The number as imported: with its country when it can be told, else as it is in the file. */
    public static String orAsIs(String raw) { String c = canonical(raw); return c == null ? raw : c; }

    /** Does a search for (part of) a number find it? 0101…, +20101…, 0020101… and 101… all do. */
    public static boolean finds(String phone, String needle) {
        if (phone == null) return false;
        String n = needle.replaceAll("\\D", "");
        if (n.length() < 3) return false;
        String full = phone.replaceAll("\\D", ""), local = "0" + phone.replaceFirst("^\\+\\d+ ", "").replaceAll("\\D", "");
        return full.contains(n) || local.contains(n) || n.startsWith("00") && n.length() >= 5 && full.startsWith(n.substring(2));
    }
}
