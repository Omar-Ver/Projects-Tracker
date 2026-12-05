package com.poms.service;

import com.poms.service.ReportService.Column;
import com.poms.service.ReportService.Highlight;
import com.poms.service.ReportService.ReportResult;
import com.poms.web.dto.SettingsDtos.SettingsDto;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDFont;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.graphics.image.PDImageXObject;
import org.springframework.stereotype.Service;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * Any report as a PDF, in the invoices' style: letterhead, title and period, headline boxes, then the table (its header
 * repeated on every page, long text wrapped, outline rows indented and shaded by level), totals, notes and page numbers.
 * A4 landscape; wide reports switch to A3 landscape and, if still too wide, a smaller font.
 */
@Service
public class ReportPdfService {

    private static final float M = 30, FOOTER_H = 30;
    private static final Color NAVY = new Color(0x0A, 0x22, 0x40);
    private static final Color CYAN = new Color(0x00, 0xA3, 0xE0);
    private static final Color GREY = new Color(0x64, 0x74, 0x8B);
    private static final Color MUTED = new Color(0x47, 0x55, 0x69);
    private static final Color LINE = new Color(0xE2, 0xE8, 0xF0);
    private static final Color HEAD_BG = new Color(0xF1, 0xF5, 0xF9);
    private static final Color PROJECT_BG = new Color(0xDB, 0xEA, 0xFE);
    private static final Color TOTAL_BG = new Color(0xE2, 0xE8, 0xF0);
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH);

    private final SettingsService settings;
    private final PDFont regular = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
    private final PDFont bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);
    private final PDFont italic = new PDType1Font(Standard14Fonts.FontName.HELVETICA_OBLIQUE);

    public ReportPdfService(SettingsService settings) { this.settings = settings; }

    public byte[] render(ReportResult r) {
        SettingsDto s = settings.get();
        try (PDDocument doc = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            new Writer(doc, r, s).write();
            doc.save(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private final class Writer {
        final PDDocument doc; final ReportResult r; final SettingsDto s;
        final List<Column> cols;
        final boolean outline;
        float W, H, contentW, size;
        float[] widths;
        PDPage page; PDPageContentStream cs; float y;
        final List<PDPage> pages = new ArrayList<>();

        Writer(PDDocument doc, ReportResult r, SettingsDto s) {
            this.doc = doc; this.r = r; this.s = s;
            this.cols = r.columns();
            this.outline = "outline".equals(r.layout());
            layout();
        }

        /** Page size, font size and column widths: each column as wide as its content needs, within limits, fitted to the page. */
        void layout() {
            // A4 at 8 / 7 / 6.5 pt, then A3 at the same sizes; whatever fits first (within 15%, text columns then wrap)
            for (PDRectangle paper : new PDRectangle[]{PDRectangle.A4, PDRectangle.A3}) {
                W = paper.getHeight(); H = paper.getWidth();       // landscape
                contentW = W - 2 * M;
                for (float sz : new float[]{8f, 7f, 6.5f}) {
                    size = sz;
                    float[] need = measure();
                    float sum = 0; for (float w : need) sum += w;
                    if (sum <= contentW * 1.15f || (paper == PDRectangle.A3 && sz == 6.5f)) { widths = fit(need, sum); return; }
                }
            }
        }

        /** What each column needs at the current font size: its widest value (of the first rows), within limits. */
        float[] measure() {
            float[] need = new float[cols.size()];
            for (int c = 0; c < cols.size(); c++) {
                Column col = cols.get(c);
                float w = 0;
                for (String word : col.label().split("\\s+")) w = Math.max(w, width(word, bold, size - 0.5f));
                w = Math.max(w, Math.min(width(col.label(), bold, size - 0.5f), 90));
                int n = 0;
                for (Map<String, Object> row : r.rows()) {
                    if (n++ > 400) break;
                    float cw = width(format(row.get(col.key()), col), regular, size);
                    if (c == 0 && outline && row.get("_level") instanceof Number lv) cw += lv.intValue() * 8;
                    w = Math.max(w, cw);
                }
                if (r.totals() != null && r.totals().get(col.key()) != null) w = Math.max(w, width(format(r.totals().get(col.key()), col), bold, size));
                float max = "text".equals(col.type()) ? (c == 0 ? 230 : 170) : 90;
                need[c] = Math.max(28, Math.min(w, max)) + 8;
            }
            return need;
        }

        /** Fit to the page: text columns give or take the difference (they wrap); otherwise every column scales. */
        float[] fit(float[] need, float sum) {
            float[] w = need.clone();
            float textSum = 0;
            for (int c = 0; c < cols.size(); c++) if ("text".equals(cols.get(c).type())) textSum += w[c];
            float diff = contentW - sum;
            if (textSum > 0 && (diff > 0 || textSum + diff > textSum * 0.4f)) {
                for (int c = 0; c < cols.size(); c++) if ("text".equals(cols.get(c).type())) w[c] += diff * w[c] / textSum;
            } else {
                for (int c = 0; c < cols.size(); c++) w[c] = need[c] * contentW / sum;
            }
            return w;
        }

        void write() throws IOException {
            newPage();
            letterhead();
            highlights();
            table();
            notes();
            cs.close();
            footers();
        }

        // ------------------------------------------------------------ sections

        void letterhead() throws IOException {
            float top = H - M, x = M;
            PDImageXObject logo = logo();
            if (logo != null) {
                float h = 38, w = logo.getWidth() * h / logo.getHeight();
                if (w > 120) { w = 120; h = logo.getHeight() * w / logo.getWidth(); }
                cs.drawImage(logo, M, top - h, w, h);
                x += w + 10;
            }
            text(nz(s.companyName()), bold, 15, x, top - 14, NAVY);
            float ay = top - 27;
            for (String l : lines(s.companyAddress())) { text(l, regular, 8, x, ay, GREY); ay -= 10; }

            float rightW = contentW * 0.55f;
            List<String> titleLines = wrap(r.title().toUpperCase(Locale.ROOT), bold, 17, rightW);
            float ry = top - 15;
            for (String l : titleLines) { textRight(l, bold, 17, W - M, ry, NAVY); ry -= 19; }
            if (r.subtitle() != null)
                for (String l : wrap(r.subtitle(), regular, 9, rightW)) { textRight(l, regular, 9, W - M, ry, GREY); ry -= 11; }
            textRight("Generated: " + LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd MMM yyyy HH:mm", Locale.ENGLISH))
                    + " · " + r.rows().size() + " row" + (r.rows().size() == 1 ? "" : "s"), regular, 7.5f, W - M, ry, GREY);
            ry -= 10;
            y = Math.min(ay, ry) - 6;
            rect(M, y - 3, contentW, 3, CYAN);
            y -= 14;
        }

        void highlights() throws IOException {
            List<Highlight> hs = new ArrayList<>(r.highlights() == null ? List.of() : r.highlights());
            if (hs.isEmpty()) {
                // other reports: the row count and the first totals
                hs.add(new Highlight("Rows", String.valueOf(r.rows().size()), null));
                if (r.totals() != null)
                    for (Column c : cols) {
                        if (hs.size() >= 5) break;
                        Object v = r.totals().get(c.key());
                        if (v != null) hs.add(new Highlight(c.label(), format(v, c), "total"));
                    }
            }
            int n = Math.min(hs.size(), 6);
            if (n == 0) return;
            float gap = 8, boxW = (contentW - (n - 1) * gap) / n, boxH = 50;
            for (int i = 0; i < n; i++) {
                Highlight h = hs.get(i);
                float bx = M + i * (boxW + gap);
                boolean dark = i == 0;
                rect(bx, y - boxH, boxW, boxH, dark ? NAVY : HEAD_BG);
                text(ellipsize(h.label().toUpperCase(Locale.ROOT), bold, 7, boxW - 14), bold, 7, bx + 7, y - 12, dark ? new Color(0x8F, 0xD8, 0xF3) : CYAN);
                text(ellipsize(nz(h.value()), bold, 13, boxW - 14), bold, 13, bx + 7, y - 28, dark ? Color.WHITE : NAVY);
                if (h.sub() != null) text(ellipsize(h.sub(), regular, 7.5f, boxW - 14), regular, 7.5f, bx + 7, y - 41, dark ? new Color(0xC4, 0xEB, 0xF9) : GREY);
            }
            y -= boxH + 14;
        }

        void table() throws IOException {
            if (r.rows().isEmpty()) {
                text("No rows for these settings.", italic, 9, M, y - 10, GREY);
                y -= 24;
                return;
            }
            header();
            for (int i = 0; i < r.rows().size(); i++) {
                Map<String, Object> row = r.rows().get(i);
                int level = row.get("_level") instanceof Number lv ? lv.intValue() : -1;
                List<List<String>> cells = new ArrayList<>();
                int maxLines = 1;
                PDFont f = level == 0 || level == 1 ? bold : regular;
                for (int c = 0; c < cols.size(); c++) {
                    float indent = c == 0 && level > 0 ? level * 8 : 0;
                    List<String> ls = wrap(format(row.get(cols.get(c).key()), cols.get(c)), f, size, widths[c] - 8 - indent);
                    cells.add(ls);
                    maxLines = Math.max(maxLines, ls.size());
                }
                float rowH = 6 + maxLines * (size + 2.5f);
                // a project or PO row is not left alone at the bottom of a page: keep it with its first detail row
                float keep = level >= 0 && level < 2 && i + 1 < r.rows().size() ? size + 9 : 0;
                if (y - rowH - keep < M + FOOTER_H) { newPage(); header(); }
                if (level == 0) rect(M, y - rowH, contentW, rowH, PROJECT_BG);
                else if (level == 1) rect(M, y - rowH, contentW, rowH, HEAD_BG);
                drawCells(cells, f, level == 0 ? NAVY : level == 3 ? MUTED : Color.BLACK, level);
                y -= rowH;
                hline(y, LINE);
            }
            if (r.totals() != null && !r.totals().isEmpty()) {
                Map<String, Object> tot = new HashMap<>(r.totals());
                tot.putIfAbsent(cols.get(0).key(), "Total");
                List<List<String>> cells = new ArrayList<>();
                int maxLines = 1;
                for (int c = 0; c < cols.size(); c++) {
                    List<String> ls = wrap(format(tot.get(cols.get(c).key()), cols.get(c)), bold, size, widths[c] - 8);
                    cells.add(ls); maxLines = Math.max(maxLines, ls.size());
                }
                float rowH = 8 + maxLines * (size + 2.5f);
                if (y - rowH < M + FOOTER_H) { newPage(); header(); }
                rect(M, y - rowH, contentW, rowH, NAVY);
                drawCells(cells, bold, Color.WHITE, -1);
                y -= rowH;
            }
            y -= 12;
        }

        void drawCells(List<List<String>> cells, PDFont f, Color fg, int level) throws IOException {
            float x = M;
            for (int c = 0; c < cols.size(); c++) {
                float ty = y - size - 3;
                boolean right = numeric(cols.get(c));
                float indent = c == 0 && level > 0 ? level * 8 : 0;
                for (String t : cells.get(c)) {
                    if (right) textRight(t, f, size, x + widths[c] - 4, ty, fg);
                    else text(t, f, size, x + 4 + indent, ty, fg);
                    ty -= size + 2.5f;
                }
                x += widths[c];
            }
        }

        void header() throws IOException {
            float hs = size - 0.5f;
            List<List<String>> heads = new ArrayList<>();
            int maxLines = 1;
            for (int c = 0; c < cols.size(); c++) {
                List<String> ls = wrap(cols.get(c).label(), bold, hs, widths[c] - 8);
                heads.add(ls); maxLines = Math.max(maxLines, ls.size());
            }
            float h = 8 + maxLines * (hs + 2.5f);
            if (y - h - 20 < M + FOOTER_H) newPage();
            rect(M, y - h, contentW, h, NAVY);
            float x = M;
            for (int c = 0; c < cols.size(); c++) {
                float ty = y - hs - 4;
                for (String t : heads.get(c)) {
                    if (numeric(cols.get(c))) textRight(t, bold, hs, x + widths[c] - 4, ty, Color.WHITE);
                    else text(t, bold, hs, x + 4, ty, Color.WHITE);
                    ty -= hs + 2.5f;
                }
                x += widths[c];
            }
            y -= h;
        }

        void notes() throws IOException {
            for (String raw : r.notes()) {
                for (String l : wrap(raw, regular, 7.5f, contentW)) {
                    if (y - 10 < M + FOOTER_H) newPage();
                    text(l, regular, 7.5f, M, y - 8, GREY);
                    y -= 10;
                }
            }
        }

        void footers() throws IOException {
            int total = pages.size();
            for (int i = 0; i < total; i++) {
                try (PDPageContentStream f = new PDPageContentStream(doc, pages.get(i), PDPageContentStream.AppendMode.APPEND, true, true)) {
                    f.setStrokingColor(LINE); f.setLineWidth(0.6f);
                    f.moveTo(M, M + 14); f.lineTo(W - M, M + 14); f.stroke();
                    put(f, ellipsize(nz(s.companyName()) + " · " + r.title() + (r.subtitle() == null ? "" : " · " + r.subtitle()), regular, 7, contentW - 80),
                            regular, 7, M, M + 4, GREY);
                    String right = "Page " + (i + 1) + " of " + total;
                    put(f, right, regular, 7, W - M - width(right, regular, 7), M + 4, GREY);
                }
            }
        }

        void newPage() throws IOException {
            if (cs != null) cs.close();
            page = new PDPage(new PDRectangle(W, H));
            doc.addPage(page);
            pages.add(page);
            cs = new PDPageContentStream(doc, page);
            y = H - M;
            if (pages.size() > 1) {
                text(nz(s.companyName()) + " · " + r.title() + " (continued)", bold, 8.5f, M, y - 8, NAVY);
                y -= 18;
            }
        }

        // ------------------------------------------------------------ primitives

        void text(String t, PDFont f, float sz, float x, float y0, Color c) throws IOException { put(cs, t, f, sz, x, y0, c); }

        void textRight(String t, PDFont f, float sz, float right, float y0, Color c) throws IOException {
            put(cs, t, f, sz, right - width(t, f, sz), y0, c);
        }

        void rect(float x, float y0, float w, float h, Color c) throws IOException {
            cs.setNonStrokingColor(c); cs.addRect(x, y0, w, h); cs.fill();
        }

        void hline(float y0, Color c) throws IOException {
            cs.setStrokingColor(c); cs.setLineWidth(0.5f); cs.moveTo(M, y0); cs.lineTo(W - M, y0); cs.stroke();
        }

        PDImageXObject logo() {
            String url = s.logoDataUrl();
            if (url == null || !url.startsWith("data:image/")) return null;
            try {
                byte[] bytes = Base64.getDecoder().decode(url.substring(url.indexOf(',') + 1));
                return PDImageXObject.createFromByteArray(doc, bytes, "logo");
            } catch (Exception e) {
                return null;   // e.g. an SVG logo can't be embedded; the company name is still shown
            }
        }
    }

    // ================================================================== values and text

    private static boolean numeric(Column c) { return List.of("money", "int", "num", "pct").contains(c.type()); }

    static String format(Object v, Column c) {
        if (v == null) return "";
        if (v instanceof LocalDate d) return D.format(d);
        if (v instanceof Number n) {
            DecimalFormatSymbols sy = DecimalFormatSymbols.getInstance(Locale.ENGLISH);
            return switch (c.type()) {
                case "money" -> new DecimalFormat("#,##0.00", sy).format(n);
                case "pct" -> new DecimalFormat("0.0", sy).format(n) + "%";
                case "num" -> new DecimalFormat("#,##0.##", sy).format(n);
                default -> v instanceof BigDecimal b && b.stripTrailingZeros().scale() > 0 ? new DecimalFormat("#,##0.##", sy).format(n) : new DecimalFormat("#,##0", sy).format(n);
            };
        }
        return v.toString();
    }

    private void put(PDPageContentStream cs, String t, PDFont f, float size, float x, float y, Color c) throws IOException {
        if (t == null || t.isEmpty()) return;
        cs.beginText();
        cs.setFont(f, size);
        cs.setNonStrokingColor(c);
        cs.newLineAtOffset(x, y);
        cs.showText(safe(t, f));
        cs.endText();
    }

    private float width(String t, PDFont f, float size) {
        try { return f.getStringWidth(safe(t, f)) / 1000f * size; }
        catch (IOException e) { return t.length() * size * 0.5f; }
    }

    /** Standard PDF fonts only cover Western characters: replace anything else so rendering never fails. */
    private static String safe(String t, PDFont f) {
        StringBuilder sb = new StringBuilder(t.length());
        for (int i = 0; i < t.length(); ) {
            int cp = t.codePointAt(i);
            String ch = new String(Character.toChars(cp));
            i += Character.charCount(cp);
            if (cp == '→') { sb.append("->"); continue; }
            if (cp == '−') { sb.append('-'); continue; }
            if (cp == '÷') { sb.append('/'); continue; }
            if (cp < 32) { sb.append(' '); continue; }
            try { f.encode(ch); sb.append(ch); } catch (Exception e) { sb.append('?'); }
        }
        return sb.toString();
    }

    private List<String> wrap(String text, PDFont f, float size, float maxW) {
        List<String> out = new ArrayList<>();
        if (text == null || text.isBlank()) { out.add(""); return out; }
        StringBuilder line = new StringBuilder();
        for (String word : text.trim().split("\\s+")) {
            String candidate = line.isEmpty() ? word : line + " " + word;
            if (width(candidate, f, size) <= maxW) { line.setLength(0); line.append(candidate); continue; }
            if (!line.isEmpty()) { out.add(line.toString()); line.setLength(0); }
            String rest = word;
            while (width(rest, f, size) > maxW && rest.length() > 1) {
                int k = rest.length() - 1;
                while (k > 1 && width(rest.substring(0, k), f, size) > maxW) k--;
                out.add(rest.substring(0, k));
                rest = rest.substring(k);
            }
            line.append(rest);
        }
        if (!line.isEmpty()) out.add(line.toString());
        return out;
    }

    private String ellipsize(String t, PDFont f, float size, float maxW) {
        if (width(t, f, size) <= maxW) return t;
        String x = t;
        while (x.length() > 1 && width(x + "...", f, size) > maxW) x = x.substring(0, x.length() - 1);
        return x + "...";
    }

    private static List<String> lines(String s) {
        if (s == null || s.isBlank()) return List.of();
        return Arrays.stream(s.split("\\r?\\n")).map(String::trim).filter(l -> !l.isEmpty()).toList();
    }

    private static String nz(String s) { return s == null ? "" : s; }
}
