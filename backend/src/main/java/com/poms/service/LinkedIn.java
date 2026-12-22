package com.poms.service;

import com.poms.common.ApiException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.interactive.action.PDActionURI;
import org.apache.pdfbox.pdmodel.interactive.annotation.PDAnnotation;
import org.apache.pdfbox.pdmodel.interactive.annotation.PDAnnotationLink;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFHyperlink;

import java.io.ByteArrayInputStream;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * LinkedIn profile addresses: found in a CV (its links first, then its text) and kept in one form,
 * https://www.linkedin.com/in/name. Nothing is ever read from LinkedIn itself.
 */
public final class LinkedIn {
    private LinkedIn() {}

    private static final Pattern PROFILE = Pattern.compile("^(?:https?://)?(?:[a-z]{2,3}\\.)?linkedin\\.com/in/([^/?#\\s\"'<>\\\\]{2,150})/?(?:[/?#].*)?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern IN_TEXT = Pattern.compile("(?<![\\w.@-])(?:https?://)?(?:[a-z]{2,3}\\.)?linkedin\\.com/in/([\\p{L}\\p{N}_%.~-]{2,150})", Pattern.CASE_INSENSITIVE);

    /** The address in its one form, or null when it isn't a LinkedIn profile. */
    public static String clean(String raw) {
        if (raw == null) return null;
        Matcher m = PROFILE.matcher(raw.trim());
        return m.matches() ? "https://www.linkedin.com/in/" + m.group(1) : null;
    }

    /** As typed by someone: blank = none; anything that isn't a profile address is refused. */
    static String required(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String c = clean(raw);
        if (c == null) throw ApiException.rule("Not a LinkedIn profile.", Map.of("linkedin", "Enter a profile address, like linkedin.com/in/their-name."));
        return c;
    }

    static String inText(String text) {
        if (text == null) return null;
        // LinkedIn's own PDF breaks a long address after a hyphen and writes "(LinkedIn)" after it
        String t = text.replaceAll("(?i)(linkedin\\.com/in/[^\\s]*-)\\R\\s*([^\\s(]+)(?=\\s*\\(LinkedIn\\))", "$1$2");
        Matcher m = IN_TEXT.matcher(t);
        return m.find() ? "https://www.linkedin.com/in/" + m.group(1).replaceAll("[.\\-]+$", "") : null;
    }

    /** The profile a CV points to: a link behind a word or an icon counts too. */
    static String inFile(String fileName, byte[] data, String text) {
        String n = fileName == null ? "" : fileName.toLowerCase(Locale.ROOT);
        try {
            if (n.endsWith(".pdf")) {
                try (PDDocument doc = Loader.loadPDF(data)) {
                    for (PDPage page : doc.getPages())
                        for (PDAnnotation a : page.getAnnotations())
                            if (a instanceof PDAnnotationLink l && l.getAction() instanceof PDActionURI u) {
                                String found = clean(u.getURI());
                                if (found != null) return found;
                            }
                }
            } else if (n.endsWith(".docx")) {
                try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(data))) {
                    for (XWPFHyperlink h : doc.getHyperlinks()) {
                        String found = clean(h.getURL());
                        if (found != null) return found;
                    }
                }
            }
        } catch (Exception ignored) {
            // the links are an extra: the text below is still looked at
        }
        return inText(text);
    }
}
