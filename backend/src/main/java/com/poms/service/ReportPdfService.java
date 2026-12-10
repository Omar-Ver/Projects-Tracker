package com.poms.service;

import com.poms.service.ReportService.ChartSeries;
import com.poms.service.ReportService.ChartSpec;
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
 * Any report as a PDF, in the invoices' style: letterhead, title and period, then the sections in the order asked for
 * (headline boxes, the chart shown on screen, the table, notes) and page numbers.
 * <p>The table: header repeated on every page, long text wrapped, amounts and dates never broken, outline rows indented
 * and shaded by level. A4 landscape; wider reports go to A3 and smaller type; a report still too wide is split into
 * column sets printed one after the other, each repeating the first column so every row stays named.</p>
 */
@Service
public class ReportPdfService {

    /** What the PDF shows and in which order; the chart as it was on screen. */
    public record PdfOptions(List<String> sections, ChartSpec chart) {
        static final List<String> ALL = List.of("highlights", "chart", "table", "notes");
        List<String> order() {
            if (sections == null || sections.isEmpty()) return ALL;
            return sections.stream().filter(ALL::contains).distinct().toList();
        }
    }

    private static final float M = 30, FOOTER_H = 30;
    private static final Color NAVY = new Color(0x0A, 0x22, 0x40);
    private static final Color CYAN = new Color(0x00, 0xA3, 0xE0);
    private static final Color GREY = new Color(0x64, 0x74, 0x8B);
    private static final Color MUTED = new Color(0x47, 0x55, 0x69);
    private static final Color LINE = new Color(0xE2, 0xE8, 0xF0);
    private static final Color HEAD_BG = new Color(0xF1, 0xF5, 0xF9);
    private static final Color PROJECT_BG = new Color(0xDB, 0xEA, 0xFE);
    private static final Color INK = new Color(0x19, 0x19, 0x19), INK_2 = new Color(0x66, 0x66, 0x66);
    private static final Color GRID = new Color(0xE7, 0xE7, 0xE7), AXIS = new Color(0xC2, 0xC2, 0xC2);
    /** The app's chart colours (light), in their fixed order; validated as a categorical set. */
    private static final Color[] SERIES = {new Color(0x2A, 0x78, 0xD6), new Color(0xEB, 0x68, 0x34), new Color(0x1B, 0xAF, 0x7A),
            new Color(0xF2, 0xA6, 0x00), new Color(0xEE, 0x7F, 0xAC), new Color(0x00, 0x8A, 0x17)};
    private static final Color OTHER = new Color(0x9A, 0x99, 0x93);
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH);

    private final SettingsService settings;
    private final PDFont regular = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
    private final PDFont bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);
    private final PDFont italic = new PDType1Font(Standard14Fonts.FontName.HELVETICA_OBLIQUE);

    public ReportPdfService(SettingsService settings) { this.settings = settings; }

    public byte[] render(ReportResult r) { return render(r, null); }

    public byte[] render(ReportResult r, PdfOptions opts) {
        SettingsDto s = settings.get();
        try (PDDocument doc = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            new Writer(doc, r, s, opts == null ? new PdfOptions(null, null) : opts).write();
            doc.save(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private final class Writer {
        final PDDocument doc; final ReportResult r; final SettingsDto s; final PdfOptions opts;
        final List<Column> all;
        final boolean outline;
        float W, H, contentW, size;
        /** Column sets: indexes into {@link #all}; one set unless the report is too wide for one page. */
        List<int[]> bands = new ArrayList<>();
        List<float[]> bandWidths = new ArrayList<>();
        List<Column> cols; float[] widths;   // the set being printed
        /** Per column (index into {@link #all}): the narrowest it may get, its longest word, so no word is ever split. */
        float[] least;
        PDPage page; PDPageContentStream cs; float y;
        final List<PDPage> pages = new ArrayList<>();

        Writer(PDDocument doc, ReportResult r, SettingsDto s, PdfOptions opts) {
            this.doc = doc; this.r = r; this.s = s; this.opts = opts;
            this.all = r.columns();
            this.outline = "outline".equals(r.layout());
            layout();
        }

        /** Paper, type size and column widths: one page wide if at all readable, otherwise column sets. */
        void layout() {
            int[] every = new int[all.size()];
            for (int i = 0; i < every.length; i++) every[i] = i;
            for (PDRectangle paper : new PDRectangle[]{PDRectangle.A4, PDRectangle.A3}) {
                W = paper.getHeight(); H = paper.getWidth();       // landscape
                contentW = W - 2 * M;
                for (float sz : new float[]{8f, 7f, 6.5f}) {
                    size = sz;
                    float[] need = measure(every);
                    if (sum(need) <= contentW * 1.12f && floor(every, need) <= contentW) { bands.add(every); bandWidths.add(fit(every, need)); return; }
                }
            }
            // too wide for one A3 page: A4 at 7pt, the first column on every set, the others in order, as many as fit
            W = PDRectangle.A4.getHeight(); H = PDRectangle.A4.getWidth(); contentW = W - 2 * M; size = 7f;
            float[] need = measure(every);
            List<Integer> current = new ArrayList<>(List.of(0));
            float used = need[0];
            for (int c = 1; c < all.size(); c++) {
                if (current.size() > 1 && used + need[c] > contentW) {
                    addBand(current, need);
                    current = new ArrayList<>(List.of(0)); used = need[0];
                }
                current.add(c); used += need[c];
            }
            addBand(current, need);
        }

        void addBand(List<Integer> idx, float[] needAll) {
            int[] band = idx.stream().mapToInt(Integer::intValue).toArray();
            float[] need = new float[band.length];
            for (int i = 0; i < band.length; i++) need[i] = needAll[band[i]];
            bands.add(band); bandWidths.add(fit(band, need));
        }

        /** What each column needs at the current type size: its widest value (of the first rows), within limits. */
        float[] measure(int[] idx) {
            float[] need = new float[idx.length];
            if (least == null || least.length != all.size()) least = new float[all.size()];
            for (int k = 0; k < idx.length; k++) {
                Column col = all.get(idx[k]);
                boolean first = idx[k] == 0;
                float w = 0, word = 0;
                for (String part : col.label().split("\\s+")) word = Math.max(word, width(part, bold, size - 0.5f));
                w = Math.max(word, Math.min(width(col.label(), bold, size - 0.5f), 90));
                int n = 0;
                for (Map<String, Object> row : r.rows()) {
                    if (n++ > 400) break;
                    String v = format(row.get(col.key()), col);
                    PDFont f = first && outline ? bold : regular;
                    float indent = first && outline && row.get("_level") instanceof Number lv ? lv.intValue() * 8 : 0;
                    w = Math.max(w, width(v, f, size) + indent);
                    // the longest piece that must stay whole: a word, or the part of a long code between its & / . -
                    for (String part : v.split("\\s+")) word = Math.max(word, indent + Math.min(width(part, f, size), longestPiece(part, f, size)));
                }
                if (r.totals() != null && r.totals().get(col.key()) != null) w = Math.max(w, width(format(r.totals().get(col.key()), col), bold, size));
                float max = "text".equals(col.type()) ? (first ? 260 : 170) : 120;
                need[k] = Math.max(28, Math.min(w, max)) + 8;
                least[idx[k]] = isText(col) ? Math.min(need[k], Math.max(28, Math.min(word, first ? 210 : 110)) + 8) : need[k];
            }
            return need;
        }

        /** The width a long code takes when broken only after its & / . - _ , (a hard break otherwise). */
        float longestPiece(String token, PDFont f, float size) {
            float most = 0;
            int from = 0;
            for (int i = 0; i < token.length(); i++) {
                if (SOFT_BREAKS.indexOf(token.charAt(i)) >= 0 || i == token.length() - 1) {
                    most = Math.max(most, width(token.substring(from, i + 1), f, size));
                    from = i + 1;
                }
            }
            return most;
        }

        /** The table's narrowest width: text columns at their longest word, the others as measured. */
        float floor(int[] idx, float[] need) {
            float t = 0;
            for (int k = 0; k < idx.length; k++) t += isText(all.get(idx[k])) ? least[idx[k]] : need[k];
            return t;
        }

        /** Fit to the page: text columns give or take the difference (they wrap); amounts and dates keep their width. */
        float[] fit(int[] idx, float[] need) {
            float[] w = need.clone();
            float textSum = 0, total = sum(need);
            for (int k = 0; k < idx.length; k++) if (isText(all.get(idx[k]))) textSum += w[k];
            float diff = contentW - total;
            if (diff >= 0) {
                // room to spare: the text columns share it
                if (textSum > 0) for (int k = 0; k < idx.length; k++) { if (isText(all.get(idx[k]))) w[k] += diff * need[k] / textSum; }
                else for (int k = 0; k < idx.length; k++) w[k] = need[k] * contentW / total;
                return w;
            }
            // too wide: the text columns give up what they can spare above their longest word ("Ended" never becomes "Ende d")
            float spare = 0;
            for (int k = 0; k < idx.length; k++) if (isText(all.get(idx[k]))) spare += Math.max(0, need[k] - least[idx[k]]);
            float cut = Math.min(-diff, spare);
            if (spare > 0) for (int k = 0; k < idx.length; k++) if (isText(all.get(idx[k]))) w[k] -= cut * Math.max(0, need[k] - least[idx[k]]) / spare;
            float now = sum(w);
            if (now > contentW) for (int k = 0; k < idx.length; k++) w[k] = w[k] * contentW / now;
            return w;
        }

        void use(int band) {
            int[] idx = bands.get(band);
            cols = new ArrayList<>();
            for (int i : idx) cols.add(all.get(i));
            widths = bandWidths.get(band);
        }

        void write() throws IOException {
            newPage();
            letterhead();
            for (String section : opts.order()) {
                switch (section) {
                    case "highlights" -> highlights();
                    case "chart" -> chart();
                    case "table" -> table();
                    case "notes" -> notes();
                    default -> { }
                }
            }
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
                    for (Column c : all) {
                        if (hs.size() >= 6) break;
                        Object v = r.totals().get(c.key());
                        if (v != null) hs.add(new Highlight(c.label(), format(v, c), "total"));
                    }
            }
            float gap = 8, boxH = 50;
            for (int start = 0; start < hs.size(); start += 6) {
                int n = Math.min(6, hs.size() - start);
                float boxW = (contentW - 5 * gap) / 6;
                if (hs.size() <= 6) boxW = (contentW - (n - 1) * gap) / n;
                room(boxH + 14);
                for (int i = 0; i < n; i++) {
                    Highlight h = hs.get(start + i);
                    float bx = M + i * (boxW + gap);
                    boolean dark = start + i == 0;
                    rect(bx, y - boxH, boxW, boxH, dark ? NAVY : HEAD_BG);
                    text(ellipsize(h.label().toUpperCase(Locale.ROOT), bold, 7, boxW - 14), bold, 7, bx + 7, y - 12, dark ? new Color(0x8F, 0xD8, 0xF3) : CYAN);
                    text(ellipsize(nz(h.value()), bold, 13, boxW - 14), bold, 13, bx + 7, y - 28, dark ? Color.WHITE : NAVY);
                    if (h.sub() != null) text(ellipsize(h.sub(), regular, 7.5f, boxW - 14), regular, 7.5f, bx + 7, y - 41, dark ? new Color(0xC4, 0xEB, 0xF9) : GREY);
                }
                y -= boxH + (start + 6 < hs.size() ? 8 : 14);
            }
        }

        void table() throws IOException {
            if (r.rows().isEmpty()) {
                room(24);
                text("No rows for these settings.", italic, 9, M, y - 10, GREY);
                y -= 24;
                return;
            }
            for (int b = 0; b < bands.size(); b++) {
                use(b);
                if (bands.size() > 1) {
                    if (b > 0) newPage();
                    room(60);
                    String first = all.get(0).label();
                    String names = String.join(", ", cols.subList(1, cols.size()).stream().map(Column::label).toList());
                    text("Table, part " + (b + 1) + " of " + bands.size(), bold, 9, M, y - 9, NAVY);
                    for (String l : wrap("Columns: " + names + (b == 0 ? "" : "  (" + first + " repeated to name each row)"), regular, 7.5f, contentW)) {
                        y -= 10;
                        text(l, regular, 7.5f, M, y - 9, GREY);
                    }
                    y -= 16;
                }
                rows();
            }
        }

        void rows() throws IOException {
            header();
            for (int i = 0; i < r.rows().size(); i++) {
                Map<String, Object> row = r.rows().get(i);
                int level = row.get("_level") instanceof Number lv ? lv.intValue() : -1;
                PDFont f = level == 0 || level == 1 ? bold : regular;
                List<List<String>> cells = cells(row, f, level);
                int maxLines = cells.stream().mapToInt(List::size).max().orElse(1);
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
                List<List<String>> cells = cells(tot, bold, -1);
                int maxLines = cells.stream().mapToInt(List::size).max().orElse(1);
                float rowH = 8 + maxLines * (size + 2.5f);
                if (y - rowH < M + FOOTER_H) { newPage(); header(); }
                rect(M, y - rowH, contentW, rowH, NAVY);
                drawCells(cells, bold, Color.WHITE, -1);
                y -= rowH;
            }
            y -= 12;
        }

        /** Text wraps; amounts, counts and dates stay on one line (drawn smaller if a column is ever too narrow). */
        List<List<String>> cells(Map<String, Object> row, PDFont f, int level) {
            List<List<String>> cells = new ArrayList<>();
            for (int c = 0; c < cols.size(); c++) {
                float indent = c == 0 && level > 0 ? level * 8 : 0;
                String v = format(row.get(cols.get(c).key()), cols.get(c));
                cells.add(isText(cols.get(c)) ? wrap(v, f, size, widths[c] - 8 - indent) : List.of(v));
            }
            return cells;
        }

        void drawCells(List<List<String>> cells, PDFont f, Color fg, int level) throws IOException {
            float x = M;
            for (int c = 0; c < cols.size(); c++) {
                float ty = y - size - 3;
                boolean right = numeric(cols.get(c));
                float indent = c == 0 && level > 0 ? level * 8 : 0;
                float room = widths[c] - 8 - indent;
                for (String t : cells.get(c)) {
                    float sz = isText(cols.get(c)) ? size : Math.min(size, size * room / Math.max(1, width(t, f, size)));
                    if (right) textRight(t, f, sz, x + widths[c] - 4, ty, fg);
                    else text(t, f, sz, x + 4 + indent, ty, fg);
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
            if (y - h - 3 * (size + 9) < M + FOOTER_H) newPage();   // never a header alone at the foot of a page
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
                    room(10);
                    text(l, regular, 7.5f, M, y - 8, GREY);
                    y -= 10;
                }
            }
            y -= 6;
        }

        // ------------------------------------------------------------ the chart

        void chart() throws IOException {
            ChartSpec ch = opts.chart();
            if (ch == null || ch.categories() == null || ch.categories().isEmpty() || ch.series() == null || ch.series().isEmpty()) return;
            List<ChartSeries> series = ch.series().subList(0, Math.min(3, ch.series().size()));
            String kind = ch.kind() == null ? "columns" : ch.kind();
            boolean single = List.of("share", "split", "area").contains(kind);
            if (single) series = series.subList(0, 1);
            int nCats = ch.categories().size();
            float plotH = switch (kind) {
                case "split" -> 28 + 10 + 30;
                case "share" -> Math.min(15, nCats) * 14 + 16;
                case "bars" -> Math.min(20, nCats) * (series.size() * ((series.size() == 1 ? 10 : 7) + 1.5f) + 4) + 16;
                default -> 190;
            };
            float legendH = series.size() > 1 || "split".equals(kind) ? 16 : 0;
            room(30 + legendH + plotH + 40);
            String title = ch.title() == null || ch.title().isBlank()
                    ? String.join(", ", series.stream().map(ChartSeries::label).toList()) : ch.title();
            text(ellipsize(title, bold, 9, contentW), bold, 9, M, y - 9, NAVY);
            y -= 18;
            if (series.size() > 1 && !"split".equals(kind)) {
                float lx = M;
                for (int i = 0; i < series.size(); i++) {
                    if (List.of("lines", "area").contains(kind)) { cs.setStrokingColor(SERIES[i]); cs.setLineWidth(1.5f); cs.moveTo(lx, y - 5); cs.lineTo(lx + 12, y - 5); cs.stroke(); }
                    else rect(lx, y - 9, 8, 8, SERIES[i]);
                    text(series.get(i).label(), regular, 7.5f, lx + 15, y - 8, INK_2);
                    lx += 15 + width(series.get(i).label(), regular, 7.5f) + 16;
                }
                y -= legendH;
            }
            switch (kind) {
                case "share" -> shareBars(ch.categories(), series.get(0), ch.type());
                case "split" -> splitBar(ch.categories(), series.get(0), ch.type());
                case "bars" -> hBars(ch.categories(), series, ch.type());
                default -> plot(kind, ch.categories(), series, ch.type(), plotH);
            }
            y -= 16;
        }

        /** Columns, stacked columns, lines and area on one value axis. */
        void plot(String kind, List<String> cats, List<ChartSeries> series, String type, float plotH) throws IOException {
            boolean stacked = "stacked".equals(kind);
            int n = cats.size();
            List<Double> vals = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                double pos = 0, neg = 0;
                for (ChartSeries s0 : series) {
                    double v = val(s0, i);
                    if (stacked) { if (v >= 0) pos += v; else neg += v; } else vals.add(v);
                }
                if (stacked) { vals.add(pos); vals.add(neg); }
            }
            double lo = Math.min(0, vals.stream().mapToDouble(d -> d).min().orElse(0)), hi = Math.max(0, vals.stream().mapToDouble(d -> d).max().orElse(0));
            List<Double> ticks = ticks(lo, hi);
            lo = ticks.get(0); hi = ticks.get(ticks.size() - 1);
            float left = M + 46, right = M + contentW - 6, top = y - 4, bottom = top - plotH;
            double span = hi - lo == 0 ? 1 : hi - lo;
            final double flo = lo;
            java.util.function.DoubleUnaryOperator yOf = v -> bottom + (v - flo) / span * plotH;
            for (double t : ticks) {
                float ty = (float) yOf.applyAsDouble(t);
                cs.setStrokingColor(t == 0 ? AXIS : GRID); cs.setLineWidth(0.5f);
                cs.moveTo(left, ty); cs.lineTo(right, ty); cs.stroke();
                textRight(compact(t, type), regular, 6.5f, left - 5, ty - 2.2f, INK_2);
            }
            float band = (right - left) / n;
            float y0 = (float) yOf.applyAsDouble(0);
            // category labels, as many as fit, counted back from the last one
            int every = Math.max(1, (int) Math.ceil(n / Math.max(1.0, Math.floor((right - left) / 48))));
            for (int i = 0; i < n; i++) {
                if ((n - 1 - i) % every != 0) continue;
                String l = ellipsize(nz(cats.get(i)), regular, 6.5f, band * every - 4);
                float cx = left + band * i + band / 2;
                text(l, regular, 6.5f, cx - width(l, regular, 6.5f) / 2, bottom - 10, INK_2);
            }
            if ("columns".equals(kind) || stacked) {
                float barW = stacked ? Math.min(18, band * 0.62f) : Math.max(1.5f, Math.min(18, (band * 0.72f - 1.5f * (series.size() - 1)) / series.size()));
                float groupW = stacked ? barW : barW * series.size() + 1.5f * (series.size() - 1);
                for (int i = 0; i < n; i++) {
                    float gx = left + band * i + band / 2 - groupW / 2;
                    if (stacked) {
                        double pos = 0, neg = 0;
                        int lastPos = -1, lastNeg = -1;
                        for (int k = 0; k < series.size(); k++) { double v = val(series.get(k), i); if (v > 0) lastPos = k; else if (v < 0) lastNeg = k; }
                        for (int k = 0; k < series.size(); k++) {
                            double v = val(series.get(k), i);
                            if (v == 0) continue;
                            double from = v > 0 ? pos : neg, to = from + v;
                            if (v > 0) pos = to; else neg = to;
                            float a = (float) yOf.applyAsDouble(from), b = (float) yOf.applyAsDouble(to);
                            // 1.5pt surface gap between segments; only the outermost segment gets the rounded end
                            float gapA = from == 0 ? 0 : (v > 0 ? 0.75f : -0.75f), gapB = (k == (v > 0 ? lastPos : lastNeg)) ? 0 : (v > 0 ? -0.75f : 0.75f);
                            bar(gx, barW, a + gapA, b + gapB, k == (v > 0 ? lastPos : lastNeg), SERIES[k]);
                        }
                    } else {
                        for (int k = 0; k < series.size(); k++) {
                            double v = val(series.get(k), i);
                            if (v == 0) continue;
                            bar(gx + k * (barW + 1.5f), barW, y0, (float) yOf.applyAsDouble(v), true, SERIES[k]);
                        }
                    }
                }
            } else {   // lines / area
                boolean area = "area".equals(kind);
                for (int k = 0; k < series.size(); k++) {
                    ChartSeries s0 = series.get(k);
                    if (area) {
                        Color wash = blend(SERIES[k], 0.14f);
                        cs.setNonStrokingColor(wash);
                        cs.moveTo(left + band / 2, y0);
                        for (int i = 0; i < n; i++) cs.lineTo(left + band * i + band / 2, (float) yOf.applyAsDouble(val(s0, i)));
                        cs.lineTo(left + band * (n - 1) + band / 2, y0);
                        cs.closePath(); cs.fill();
                    }
                    cs.setStrokingColor(SERIES[k]); cs.setLineWidth(1.5f);
                    cs.setLineCapStyle(1); cs.setLineJoinStyle(1);
                    for (int i = 0; i < n; i++) {
                        float px = left + band * i + band / 2, py = (float) yOf.applyAsDouble(val(s0, i));
                        if (i == 0) cs.moveTo(px, py); else cs.lineTo(px, py);
                    }
                    cs.stroke();
                    for (int i = 0; i < n; i++) {
                        if (n > 24 && i != n - 1) continue;
                        float px = left + band * i + band / 2, py = (float) yOf.applyAsDouble(val(s0, i));
                        circle(px, py, 3.6f, Color.WHITE);
                        circle(px, py, 2.6f, SERIES[k]);
                    }
                }
                // the latest value named at the end of a single line
                if (series.size() == 1) {
                    double last = val(series.get(0), n - 1);
                    String l = compact(last, type);
                    textRight(l, bold, 7, right, (float) yOf.applyAsDouble(last) + 6, INK);
                }
            }
            y = bottom - 18;
        }

        /** Horizontal bars, one row per category in the report's order (long names read better). */
        void hBars(List<String> cats, List<ChartSeries> series, String type) throws IOException {
            int n = Math.min(cats.size(), 20);
            double max = 0;
            for (ChartSeries s0 : series) for (int i = 0; i < n; i++) max = Math.max(max, Math.abs(val(s0, i)));
            if (max == 0) max = 1;
            float labelW = 150, valueW = 70, left = M + labelW, barMax = contentW - labelW - valueW;
            float thick = series.size() == 1 ? 10 : 7, rowH = series.size() * (thick + 1.5f) + 4;
            for (int i = 0; i < n; i++) {
                float ry = y - i * rowH;
                text(ellipsize(nz(cats.get(i)), regular, 7, labelW - 8), regular, 7, M, ry - rowH / 2 - 2.5f, INK_2);
                for (int k = 0; k < series.size(); k++) {
                    double v = Math.max(0, val(series.get(k), i));
                    float by = ry - 2 - k * (thick + 1.5f) - thick;
                    float w = (float) (v / max * barMax);
                    if (w > 0) hbar(left, by, w, thick, SERIES[k]);
                    if (series.size() == 1) text(format(v, type), regular, 7, left + w + 4, by + 2.5f, INK);
                }
            }
            y -= n * rowH + 4;
            if (cats.size() > n) { text("…and " + (cats.size() - n) + " more (see the table).", italic, 7, M, y - 8, GREY); y -= 12; }
        }

        /** Ranked bars, largest first, one hue, each with its share of the total. */
        void shareBars(List<String> cats, ChartSeries s0, String type) throws IOException {
            List<Object[]> rows = new ArrayList<>();
            for (int i = 0; i < cats.size(); i++) { double v = val(s0, i); if (v > 0) rows.add(new Object[]{cats.get(i), v}); }
            rows.sort((a, b) -> Double.compare((double) b[1], (double) a[1]));
            double total = rows.stream().mapToDouble(o -> (double) o[1]).sum();
            if (rows.isEmpty()) { text("No positive values to compare.", italic, 8, M, y - 8, GREY); y -= 14; return; }
            double max = (double) rows.get(0)[1];
            float labelW = 150, valueW = 110, left = M + labelW, barMax = contentW - labelW - valueW;
            int shown = Math.min(15, rows.size());
            for (int i = 0; i < shown; i++) {
                float ry = y - i * 14;
                double v = (double) rows.get(i)[1];
                text(ellipsize(nz((String) rows.get(i)[0]), regular, 7, labelW - 8), regular, 7, M, ry - 9, INK_2);
                hbar(left, ry - 11, Math.max(0.5f, (float) (v / max * barMax)), 9, SERIES[0]);
                String value = format(v, type);
                text(value, bold, 7, left + barMax + 6, ry - 9, INK);
                text(pct(v / total), regular, 7, left + barMax + 10 + width(value, bold, 7), ry - 9, GREY);
            }
            y -= shown * 14 + 4;
            if (rows.size() > shown) { text("…and " + (rows.size() - shown) + " more (see the table).", italic, 7, M, y - 8, GREY); y -= 12; }
        }

        /** One whole split into its parts: the five largest and "Other", shares printed where they fit, a legend of names. */
        void splitBar(List<String> cats, ChartSeries s0, String type) throws IOException {
            List<Object[]> parts = new ArrayList<>();
            for (int i = 0; i < cats.size(); i++) { double v = val(s0, i); if (v > 0) parts.add(new Object[]{nz(cats.get(i)), v}); }
            parts.sort((a, b) -> Double.compare((double) b[1], (double) a[1]));
            if (parts.isEmpty()) { text("No positive values to split.", italic, 8, M, y - 8, GREY); y -= 14; return; }
            if (parts.size() > 6) {
                double rest = parts.subList(5, parts.size()).stream().mapToDouble(o -> (double) o[1]).sum();
                int folded = parts.size() - 5;
                parts = new ArrayList<>(parts.subList(0, 5));
                parts.add(new Object[]{"Other (" + folded + ")", rest});
            }
            double total = parts.stream().mapToDouble(o -> (double) o[1]).sum();
            float x = M, h = 28, gap = 1.5f, avail = contentW - gap * (parts.size() - 1);
            for (int i = 0; i < parts.size(); i++) {
                double v = (double) parts.get(i)[1];
                float w = (float) (v / total * avail);
                Color c = ((String) parts.get(i)[0]).startsWith("Other (") ? OTHER : SERIES[i];
                roundRect(x, y - h, w, h, 3, c);
                String share = pct(v / total);
                Color ink = c == SERIES[3] ? new Color(0x0B, 0x0B, 0x0B) : Color.WHITE;
                if (width(share, bold, 8) + 10 <= w) text(share, bold, 8, x + 5, y - h / 2 - 3, ink);
                x += w + gap;
            }
            y -= h + 10;
            float lx = M;
            for (int i = 0; i < parts.size(); i++) {
                String name = (String) parts.get(i)[0];
                String label = name + "  " + format((double) parts.get(i)[1], type);
                float lw = 13 + width(label, regular, 7.5f) + 14;
                if (lx + lw > M + contentW) { lx = M; y -= 12; }
                rect(lx, y - 8, 8, 8, name.startsWith("Other (") ? OTHER : SERIES[i]);
                text(label, regular, 7.5f, lx + 12, y - 7.5f, INK_2);
                lx += lw;
            }
            y -= 16;
        }

        double val(ChartSeries s0, int i) {
            List<BigDecimal> v = s0.values();
            return v == null || i >= v.size() || v.get(i) == null ? 0 : v.get(i).doubleValue();
        }

        /** A vertical bar from a to b, 3pt rounded at the data end (b) when asked, square at the baseline. */
        void bar(float x, float w, float a, float b, boolean round, Color c) throws IOException {
            float r = round ? Math.min(3, Math.min(w / 2, Math.abs(b - a))) : 0, k = 0.552f * r;
            cs.setNonStrokingColor(c);
            if (b >= a) {
                cs.moveTo(x, a); cs.lineTo(x, b - r);
                cs.curveTo(x, b - r + k, x + r - k, b, x + r, b); cs.lineTo(x + w - r, b);
                cs.curveTo(x + w - r + k, b, x + w, b - r + k, x + w, b - r); cs.lineTo(x + w, a);
            } else {
                cs.moveTo(x, a); cs.lineTo(x, b + r);
                cs.curveTo(x, b + r - k, x + r - k, b, x + r, b); cs.lineTo(x + w - r, b);
                cs.curveTo(x + w - r + k, b, x + w, b + r - k, x + w, b + r); cs.lineTo(x + w, a);
            }
            cs.closePath(); cs.fill();
        }

        /** A horizontal bar from x, rounded at its right (data) end. */
        void hbar(float x, float y0, float w, float h, Color c) throws IOException {
            float r = Math.min(3, Math.min(h / 2, w)), k = 0.552f * r;
            cs.setNonStrokingColor(c);
            cs.moveTo(x, y0); cs.lineTo(x + w - r, y0);
            cs.curveTo(x + w - r + k, y0, x + w, y0 + r - k, x + w, y0 + r); cs.lineTo(x + w, y0 + h - r);
            cs.curveTo(x + w, y0 + h - r + k, x + w - r + k, y0 + h, x + w - r, y0 + h); cs.lineTo(x, y0 + h);
            cs.closePath(); cs.fill();
        }

        void roundRect(float x, float y0, float w, float h, float r, Color c) throws IOException {
            r = Math.min(r, Math.min(w / 2, h / 2));
            float k = 0.552f * r;
            cs.setNonStrokingColor(c);
            cs.moveTo(x + r, y0); cs.lineTo(x + w - r, y0);
            cs.curveTo(x + w - r + k, y0, x + w, y0 + r - k, x + w, y0 + r); cs.lineTo(x + w, y0 + h - r);
            cs.curveTo(x + w, y0 + h - r + k, x + w - r + k, y0 + h, x + w - r, y0 + h); cs.lineTo(x + r, y0 + h);
            cs.curveTo(x + r - k, y0 + h, x, y0 + h - r + k, x, y0 + h - r); cs.lineTo(x, y0 + r);
            cs.curveTo(x, y0 + r - k, x + r - k, y0, x + r, y0);
            cs.closePath(); cs.fill();
        }

        void circle(float cx, float cy, float r, Color c) throws IOException {
            float k = 0.552f * r;
            cs.setNonStrokingColor(c);
            cs.moveTo(cx + r, cy);
            cs.curveTo(cx + r, cy + k, cx + k, cy + r, cx, cy + r);
            cs.curveTo(cx - k, cy + r, cx - r, cy + k, cx - r, cy);
            cs.curveTo(cx - r, cy - k, cx - k, cy - r, cx, cy - r);
            cs.curveTo(cx + k, cy - r, cx + r, cy - k, cx + r, cy);
            cs.fill();
        }

        // ------------------------------------------------------------ pages

        /** Starts a new page when less than {@code h} is left on this one. */
        void room(float h) throws IOException { if (y - h < M + FOOTER_H) newPage(); }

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

    private static boolean isText(Column c) { return "text".equals(c.type()); }

    private static float sum(float[] a) { float s = 0; for (float v : a) s += v; return s; }

    private static Color blend(Color c, float amount) {
        return new Color(Math.round(255 + (c.getRed() - 255) * amount), Math.round(255 + (c.getGreen() - 255) * amount), Math.round(255 + (c.getBlue() - 255) * amount));
    }

    private static String pct(double share) { return new DecimalFormat("0.0", DecimalFormatSymbols.getInstance(Locale.ENGLISH)).format(share * 100) + "%"; }

    /** A chart value as the table would show it. */
    private static String format(double v, String type) {
        DecimalFormatSymbols sy = DecimalFormatSymbols.getInstance(Locale.ENGLISH);
        return switch (type == null ? "int" : type) {
            case "money" -> new DecimalFormat("#,##0.00", sy).format(v);
            case "pct" -> new DecimalFormat("0.0", sy).format(v) + "%";
            case "num" -> new DecimalFormat("#,##0.##", sy).format(v);
            default -> new DecimalFormat("#,##0.##", sy).format(v);
        };
    }

    /** Axis ticks: 950, 1.2k, 12k, 1.5M. */
    private static String compact(double v, String type) {
        double a = Math.abs(v);
        DecimalFormatSymbols sy = DecimalFormatSymbols.getInstance(Locale.ENGLISH);
        String s = a >= 1e6 ? new DecimalFormat(a >= 1e7 ? "0" : "0.#", sy).format(v / 1e6) + "M"
                : a >= 1e3 ? new DecimalFormat(a >= 1e4 ? "0" : "0.#", sy).format(v / 1e3) + "k"
                : new DecimalFormat("#,##0.##", sy).format(v);
        return "pct".equals(type) ? s + "%" : s;
    }

    /** "Nice" ticks covering [min, max], including 0. */
    private static List<Double> ticks(double min, double max) {
        if (min == max) { max = max == 0 ? 1 : max * 1.2; min = Math.min(0, min); }
        double span = max - min, raw = span / 5, pow = Math.pow(10, Math.floor(Math.log10(raw))), step = raw;
        for (double m : new double[]{1, 2, 2.5, 5, 10}) if (span / (m * pow) <= 5) { step = m * pow; break; }
        double lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
        List<Double> out = new ArrayList<>();
        for (double v = lo; v <= hi + step / 1e6; v += step) out.add(Math.round(v * 1e10) / 1e10);
        return out;
    }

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

    /** Where a long code without spaces may break: after one of these (ITAI&amp;AUTOMATION…, BI/DWH…, DEVELOPER.JR). */
    private static final String SOFT_BREAKS = "&/.-_,:;)+|·";

    private List<String> wrap(String text, PDFont f, float size, float maxW) {
        List<String> out = new ArrayList<>();
        if (text == null || text.isBlank()) { out.add(""); return out; }
        StringBuilder line = new StringBuilder();
        for (String word : text.trim().split("\\s+")) {
            String candidate = line.isEmpty() ? word : line + " " + word;
            if (width(candidate, f, size) <= maxW) { line.setLength(0); line.append(candidate); continue; }
            if (width(word, f, size) <= maxW) {
                // the word fits a line of its own: it starts the next line, whole
                out.add(line.toString()); line.setLength(0); line.append(word); continue;
            }
            // longer than a line: it has to break, so it fills this line first, at a natural point where there is one
            String rest = candidate;
            while (width(rest, f, size) > maxW && rest.length() > 1) {
                int k = rest.length() - 1;
                while (k > 1 && width(rest.substring(0, k), f, size) > maxW) k--;
                int soft = -1;
                for (int j = k; j > k * 0.4; j--) {
                    char ch = rest.charAt(j - 1);
                    if (ch == ' ' || SOFT_BREAKS.indexOf(ch) >= 0) { soft = j; break; }
                }
                int at = soft > 0 ? soft : k;
                out.add(rest.substring(0, at).trim());
                rest = rest.substring(at).trim();
            }
            line.setLength(0); line.append(rest);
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
