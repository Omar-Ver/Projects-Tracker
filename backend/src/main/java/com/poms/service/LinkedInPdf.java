package com.poms.service;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.pdfbox.text.TextPosition;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * A profile saved with LinkedIn's own "Save to PDF". Its side column (contact, top skills) comes before the name in the
 * text, so the ordinary CV rules would take a skill for the name: here the name is the largest text of the first page and
 * the headline is what follows it.
 */
final class LinkedInPdf {
    private LinkedInPdf() {}

    record Profile(String name, String headline, List<String> skills) {}
    private record Line(String text, float size) {}

    private static final Pattern MARK = Pattern.compile("(?is).*linkedin\\.com/in/.*\\(LinkedIn\\).*");
    private static final Pattern HEADING = Pattern.compile("(?i)contact|top skills|languages|certifications|honors-awards|publications|patents|summary|experience|education");

    /** Null when the file isn't one of LinkedIn's own PDFs. */
    static Profile read(byte[] pdf, String text) {
        if (text == null || !MARK.matcher(text).matches()) return null;
        List<Line> lines;
        try (PDDocument doc = Loader.loadPDF(pdf)) { lines = lines(doc); } catch (IOException | RuntimeException e) { return null; }
        if (lines.isEmpty()) return null;
        float top = 0;
        for (Line l : lines) top = Math.max(top, l.size);
        int at = -1;
        for (int i = 0; i < lines.size() && at < 0; i++) if (lines.get(i).size > top - 0.5f) at = i;
        String name = lines.get(at).text;
        int next = at + 1;
        while (next < lines.size() && lines.get(next).size > top - 0.5f) name += " " + lines.get(next++).text;   // a long name on two lines
        String headline = next < lines.size() && !HEADING.matcher(lines.get(next).text).matches() ? lines.get(next).text : null;
        // "Senior Backend Developer | Java | AWS" or "... at Company": the title only
        if (headline != null) headline = headline.split("\\s[|•·]\\s|\\s(?i:at)\\s|\\s@\\s?")[0].trim();
        if (headline != null && (headline.isEmpty() || headline.length() > 150)) headline = null;
        List<String> skills = new ArrayList<>();
        for (int i = 0; i < at; i++)
            if (lines.get(i).text.equalsIgnoreCase("Top Skills"))
                for (int k = i + 1; k < at && !HEADING.matcher(lines.get(k).text).matches() && skills.size() < 10; k++) skills.add(lines.get(k).text);
        return new Profile(name, headline, skills);
    }

    /** The lines of the first page with the size of their letters. */
    private static List<Line> lines(PDDocument doc) throws IOException {
        List<Line> out = new ArrayList<>();
        PDFTextStripper s = new PDFTextStripper() {
            private final StringBuilder line = new StringBuilder();
            private float size;
            @Override protected void writeString(String t, List<TextPosition> positions) {
                line.append(t);
                for (TextPosition p : positions) size = Math.max(size, p.getFontSizeInPt());
            }
            @Override protected void writeWordSeparator() { line.append(' '); }
            @Override protected void writeLineSeparator() { flush(); }
            @Override protected void endPage(org.apache.pdfbox.pdmodel.PDPage page) { flush(); }
            private void flush() {
                String t = line.toString().replaceAll("[\\s\\u00a0]+", " ").trim();
                if (!t.isEmpty()) out.add(new Line(t, size));
                line.setLength(0); size = 0;
            }
        };
        s.setEndPage(1);
        s.getText(doc);
        return out;
    }
}
