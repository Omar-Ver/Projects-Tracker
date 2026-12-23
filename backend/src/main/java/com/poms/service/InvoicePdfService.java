package com.poms.service;

import com.poms.domain.Project;
import com.poms.repository.ProjectRepository;
import com.poms.repository.PurchaseOrderRepository;
import com.poms.web.dto.InvoiceDtos.InvoiceLineDto;
import com.poms.web.dto.InvoiceDtos.InvoicePreview;
import com.poms.web.dto.InvoiceDtos.PoSubtotal;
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
import org.springframework.transaction.annotation.Transactional;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.TextStyle;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Server-side invoice PDF (A4 portrait), the same centred page as on screen (InvoiceDocument.jsx): letterhead, month,
 * amount due, a row of facts, then the lines by PO and the total. A PO that runs over the page repeats its heading.
 */
@Service
public class InvoicePdfService {

    private static final float W = PDRectangle.A4.getWidth(), H = PDRectangle.A4.getHeight();
    private static final float M = 36;                  // page margin
    private static final float CONTENT_W = W - 2 * M, MID = W / 2;
    private static final float BOTTOM = M + 12;         // content stays above the footer
    private static final float TOTAL_H = 63;            // the total's box and the space above it
    private static final Color INK = new Color(0x1E, 0x29, 0x3B);
    private static final Color NAVY = new Color(0x0A, 0x22, 0x40);
    private static final Color BLUE = new Color(0x00, 0x86, 0xBD);
    private static final Color BAND = new Color(0xE6, 0xF6, 0xFC);
    private static final Color GREY = new Color(0x64, 0x74, 0x8B);
    private static final Color LINE = new Color(0xE2, 0xE8, 0xF0);
    private static final Color AMBER = new Color(0x92, 0x40, 0x0E), AMBER_BG = new Color(0xFE, 0xF3, 0xC7), AMBER_BAR = new Color(0xD9, 0x77, 0x06);
    private static final Color GREEN = new Color(0x06, 0x5F, 0x46), GREEN_BG = new Color(0xD1, 0xFA, 0xE5);
    private static final Color ORANGE = new Color(0x9A, 0x34, 0x12), ORANGE_BG = new Color(0xFF, 0xED, 0xD5), ORANGE_ROW = new Color(0xFF, 0xF7, 0xED);
    private static final Color VIOLET = new Color(0x5B, 0x21, 0xB6), VIOLET_BG = new Color(0xED, 0xE9, 0xFE), VIOLET_ROW = new Color(0xF5, 0xF3, 0xFF);
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH), DAY = DateTimeFormatter.ofPattern("dd MMM", Locale.ENGLISH);

    /** Employee, line item, worked, monthly rate, amount: shares of the width, as on screen. */
    private static final float[] SHARES = {.26f, .19f, .19f, .17f, .19f};

    private final SettingsService settings;
    private final ProjectRepository projects;
    private final PurchaseOrderRepository orders;
    private final PDFont regular = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
    private final PDFont bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);

    public InvoicePdfService(SettingsService settings, ProjectRepository projects, PurchaseOrderRepository orders) {
        this.settings = settings; this.projects = projects; this.orders = orders;
    }

    /**
     * @param invoiceNumber null for a draft
     * @param issuedAt      null for a draft
     */
    @Transactional(readOnly = true)
    public byte[] render(InvoicePreview p, String invoiceNumber, Instant issuedAt) {
        SettingsDto s = settings.get();
        Map<String, String> clients = projects.findAll().stream()
                .filter(pr -> pr.getClientName() != null && !pr.getClientName().isBlank())
                .collect(Collectors.toMap(Project::getName, Project::getClientName, (a, b) -> a));
        // issued invoices store PO numbers only: recover each PO's project for the bill-to and summary
        Map<String, String> poProject = new HashMap<>();
        orders.findAllWithDetails().forEach(po -> poProject.put(po.getPoNumber(), po.getProject().getName()));
        p = withProjects(p, poProject);
        try (PDDocument doc = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            new Writer(doc, p, s, clients, invoiceNumber, issuedAt).write();
            doc.save(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static InvoicePreview withProjects(InvoicePreview p, Map<String, String> poProject) {
        List<InvoiceLineDto> lines = p.lines().stream().map(l -> l.projectName() != null ? l : new InvoiceLineDto(l.poNumber(),
                poProject.get(l.poNumber()), l.lineNumber(), l.lineDescription(), l.employeeId(), l.employeeName(), l.periodFrom(), l.periodTo(),
                l.activeDays(), l.totalDays(), l.monthlyRate(), l.amount(), l.proRated(), l.note(), l.currency(), l.kind(), l.rewardId(), l.adjustment())).toList();
        List<PoSubtotal> subs = p.subtotals().stream().map(st -> st.projectName() != null ? st
                : new PoSubtotal(st.poNumber(), poProject.get(st.poNumber()), st.currency(), st.lines(), st.amount())).toList();
        return new InvoicePreview(p.year(), p.month(), p.periodStart(), p.periodEnd(), p.totalDays(), p.projectId(), p.projectName(),
                p.poNumber(), p.currency(), lines, subs, p.total(), p.actions(), p.issues(), p.waiting());
    }

    /** People on the invoice, by the days their lines cover together (as on screen): moving to another PO mid-month is still a full month. */
    record Headcount(int all, int full, int part) {
        static Headcount of(List<InvoiceLineDto> lines) {
            Set<String> people = new HashSet<>();
            Map<String, BitSet> days = new HashMap<>();
            Map<String, Integer> month = new HashMap<>();
            for (InvoiceLineDto l : lines) {
                if ("CHARGE".equals(l.kind())) continue;
                people.add(l.employeeId());
                if (l.reward()) continue;
                int from = isPart(l) ? l.periodFrom().getDayOfMonth() : 1;
                days.computeIfAbsent(l.employeeId(), k -> new BitSet()).set(from, from + l.activeDays());
                month.putIfAbsent(l.employeeId(), l.totalDays());
            }
            int full = (int) days.entrySet().stream().filter(e -> e.getValue().cardinality() >= month.get(e.getKey())).count();
            return new Headcount(people.size(), full, days.size() - full);
        }
    }

    private static boolean isPart(InvoiceLineDto l) { return l.activeDays() < l.totalDays(); }

    /** "PO 1600000001"; numbers that already start with PO stay as they are. */
    private static String poName(String po) { return po.matches("(?i)po\\b.*") ? po : "PO " + po; }

    /** One centred piece of a table cell: text, text on a rounded tag, or (text null) the bar of days worked. */
    private record Piece(String text, PDFont font, float size, Color color, Color tag, float from, float share) {
        float height() { return text == null ? 8 : tag != null ? size + 7 : size + 3; }
    }

    /** One rendering pass; keeps the current page and y position. */
    private final class Writer {
        final PDDocument doc; final InvoicePreview p; final SettingsDto s; final Map<String, String> clients;
        final String number; final Instant issuedAt; final String cur, month;
        PDPageContentStream cs; float y;
        final List<PDPage> pages = new ArrayList<>();
        final List<String> notes = new ArrayList<>();
        final float tail;   // the total and the notes under it (a very long footer text may still run on)

        Writer(PDDocument doc, InvoicePreview p, SettingsDto s, Map<String, String> clients, String number, Instant issuedAt) {
            this.doc = doc; this.p = p; this.s = s; this.clients = clients; this.number = number; this.issuedAt = issuedAt;
            this.cur = p.currency() == null || "MIXED".equals(p.currency()) ? "" : p.currency();
            this.month = java.time.Month.of(p.month()).getDisplayName(TextStyle.FULL, Locale.ENGLISH) + " " + p.year();
            if (p.lines().stream().anyMatch(l -> !l.reward() && isPart(l))) notes.add("Part of a month = monthly rate / days in the month x days worked.");
            for (String l : lines(s.invoiceFooter())) notes.addAll(wrap(l, regular, 8, CONTENT_W));
            this.tail = TOTAL_H + (notes.isEmpty() ? 0 : Math.min(200, 12 + 12 * notes.size()));
        }

        void write() throws IOException {
            newPage();
            heading();
            if (p.lines().isEmpty()) {
                y -= 24;
                centred("Nothing billable: no employees were active on the selected POs during this month.", regular, 9.5f, GREY, CONTENT_W);
            } else {
                facts();
                Map<String, List<InvoiceLineDto>> groups = new LinkedHashMap<>();
                p.lines().forEach(l -> groups.computeIfAbsent(l.poNumber(), k -> new ArrayList<>()).add(l));
                boolean manyProjects = p.lines().stream().map(InvoiceLineDto::projectName).filter(Objects::nonNull).distinct().count() > 1;
                InvoiceLineDto last = null;
                for (var g : groups.values()) last = g.get(g.size() - 1);
                for (var g : groups.entrySet()) group(g.getKey(), g.getValue(), manyProjects, last);
                total();
            }
            notes();
            cs.close();
            footers();
        }

        // ------------------------------------------------------------ sections

        void heading() throws IOException {
            PDImageXObject logo = logo();
            float lw = 0, lh = 0;
            if (logo != null) {
                float k = Math.min(30f / logo.getHeight(), 90f / logo.getWidth());
                lw = logo.getWidth() * k; lh = logo.getHeight() * k;
            }
            float gap = logo == null ? 0 : 8;
            String name = ellipsize(nz(s.companyName()), bold, 14, CONTENT_W - lw - gap);
            float x = MID - (lw + gap + width(name, bold, 14)) / 2;
            if (logo != null) cs.drawImage(logo, x, y - 15 - lh / 2, lw, lh);
            text(name, bold, 14, x + lw + gap, y - 20, NAVY);
            y -= 32;
            for (String l : lines(s.companyAddress())) centred(l, regular, 8.5f, GREY, CONTENT_W);

            y -= 12;
            centred(number == null ? "Invoice (draft)" : "Invoice " + number, bold, 10.5f, BLUE, CONTENT_W);
            y -= 5;
            centred(month, bold, 18, INK, CONTENT_W);
            y -= 1;
            centred(D.format(p.periodStart()) + " to " + D.format(p.periodEnd()) + ", " + p.totalDays() + " days", regular, 9.5f, GREY, CONTENT_W);
            if (issuedAt != null) centred("Issued " + D.format(issuedAt.atZone(ZoneId.systemDefault())), regular, 9.5f, GREY, CONTENT_W);

            Set<String> projectNames = p.lines().stream().map(InvoiceLineDto::projectName).filter(Objects::nonNull).collect(Collectors.toCollection(TreeSet::new));
            if (p.projectName() != null) projectNames = new TreeSet<>(Set.of(p.projectName()));
            Set<String> pos = p.poNumber() != null ? Set.of(p.poNumber())
                    : p.lines().stream().map(InvoiceLineDto::poNumber).filter(Objects::nonNull).collect(Collectors.toCollection(TreeSet::new));
            Set<String> billTo = projectNames.stream().map(clients::get).filter(Objects::nonNull).collect(Collectors.toCollection(TreeSet::new));
            if (!billTo.isEmpty()) centred("Billed to " + String.join(", ", billTo), bold, 9.5f, INK, CONTENT_W);

            y -= 12;
            String due = amount(p.total(), cur);
            float size = 26;
            while (size > 12 && width(due, bold, size) > CONTENT_W) size--;
            centred(due, bold, size, INK, CONTENT_W);
            y -= 2;
            String scope = projectNames.isEmpty() && pos.isEmpty() ? "All projects"
                    : java.util.stream.Stream.of(few(projectNames), few(pos)).filter(t -> !t.isEmpty()).collect(Collectors.joining(" · "));
            centred("Amount due, " + scope, regular, 9.5f, GREY, CONTENT_W);
        }

        String few(Set<String> xs) {
            return xs.size() <= 3 ? String.join(", ", xs) : xs.stream().limit(2).collect(Collectors.joining(", ")) + " +" + (xs.size() - 2) + " more";
        }

        void facts() throws IOException {
            Headcount n = Headcount.of(p.lines());
            long pos = p.lines().stream().map(InvoiceLineDto::poNumber).distinct().count();
            List<String[]> facts = new ArrayList<>(List.of(new String[]{"" + n.all(), n.all() == 1 ? "Person" : "People"},
                    new String[]{"" + pos, pos == 1 ? "PO" : "POs"}, new String[]{"" + n.full(), "Full month"}));
            if (n.part() > 0) facts.add(new String[]{"" + n.part(), "Part of the month"});
            y -= 14;
            float total = 0;
            for (String[] f : facts) total += width(f[1], regular, 8.5f) + 36;
            float x = MID - total / 2;
            for (int i = 0; i < facts.size(); i++) {
                String[] f = facts.get(i);
                float w = width(f[1], regular, 8.5f) + 36;
                if (i > 0) rect(x, y - 27, 0.7f, 27, LINE);
                text(f[0], bold, 13, x + (w - width(f[0], bold, 13)) / 2, y - 11, INK);
                text(f[1], regular, 8.5f, x + 18, y - 24, GREY);
                x += w;
            }
            y -= 30;
        }

        /** One PO: its name between the number of lines and the subtotal, then its lines. The invoice's last line stays with the total and the notes. */
        void group(String po, List<InvoiceLineDto> lines, boolean manyProjects, InvoiceLineDto last) throws IOException {
            PoSubtotal sub = p.subtotals().stream().filter(st -> st.poNumber().equals(po)).findFirst().orElse(null);
            String left = (manyProjects && lines.get(0).projectName() != null ? lines.get(0).projectName() + ", " : "") + lines.size() + " line" + (lines.size() == 1 ? "" : "s");
            String right = sub == null ? "" : cell(sub.amount(), sub.currency());
            boolean first = true;
            for (InvoiceLineDto l : lines) {
                List<List<Piece>> cells = cells(l);
                float h = 10;
                for (List<Piece> c : cells) h = Math.max(h, 10 + height(c));
                float need = h + (l == last ? tail : 0);
                if (first) {
                    y -= 13;
                    if (y - 42 - need < BOTTOM) newPage();
                    band(poName(po), left, right);
                } else if (y - need < BOTTOM) {
                    newPage();
                    band(poName(po) + " (continued)", left, right);
                }
                Color row = InvoiceLineDto.ONE_OFF.equals(l.adjustment()) ? ORANGE_ROW : InvoiceLineDto.ONGOING.equals(l.adjustment()) ? VIOLET_ROW : null;
                if (row != null) rect(M, y - h, CONTENT_W, h, row);
                float x = M;
                for (int c = 0; c < SHARES.length; c++) {
                    float w = SHARES[c] * CONTENT_W;
                    draw(cells.get(c), x + w / 2, y - (h - height(cells.get(c))) / 2);
                    x += w;
                }
                y -= h;
                if (l != lines.get(lines.size() - 1)) rect(M, y, CONTENT_W, 0.5f, LINE);
                first = false;
            }
        }

        void band(String name, String left, String right) throws IOException {
            round(M, y - 24, CONTENT_W, 24, 7, BAND);
            String n = ellipsize(name, bold, 10.5f, CONTENT_W * .5f);
            float nw = width(n, bold, 10.5f), side = (CONTENT_W - nw) / 2 - 20;
            text(ellipsize(left, regular, 8.5f, side), regular, 8.5f, M + 10, y - 15, GREY);
            text(n, bold, 10.5f, MID - nw / 2, y - 15.5f, INK);
            text(right, bold, 10, W - M - 10 - width(right, bold, 10), y - 15.5f, INK);
            y -= 24;
            String[] heads = {"Employee", "Line item", "Worked", "Monthly rate", "Amount" + (cur.isEmpty() ? "" : " (" + cur + ")")};
            float x = M;
            for (int c = 0; c < heads.length; c++) {
                float w = SHARES[c] * CONTENT_W;
                text(heads[c], bold, 8, x + (w - width(heads[c], bold, 8)) / 2, y - 14, GREY);
                x += w;
            }
            y -= 18;
            rect(M, y, CONTENT_W, 0.5f, LINE);
        }

        List<List<Piece>> cells(InvoiceLineDto l) {
            List<List<Piece>> out = new ArrayList<>();
            for (int i = 0; i < SHARES.length; i++) out.add(new ArrayList<>());
            boolean charge = "CHARGE".equals(l.kind());
            add(out.get(0), l.employeeName(), bold, 9.5f, INK, 0);
            add(out.get(0), l.employeeId(), regular, 8, GREY, 0);
            if (charge) tag(out.get(0), "No candidate", INK, LINE);
            if (InvoiceLineDto.ONE_OFF.equals(l.adjustment())) tag(out.get(0), "One-off adjustment", ORANGE, ORANGE_BG);
            if (InvoiceLineDto.ONGOING.equals(l.adjustment())) tag(out.get(0), "Ongoing adjustment", VIOLET, VIOLET_BG);
            add(out.get(0), l.note(), regular, 8, l.reward() ? GREEN : AMBER, 0);

            if (l.lineNumber() != null) add(out.get(1), "L" + l.lineNumber(), bold, 9.5f, INK, 1);
            add(out.get(1), l.lineDescription(), regular, 8, GREY, 1);

            if (l.reward()) tag(out.get(2), "One-time reward", GREEN, GREEN_BG);
            else if (!isPart(l)) add(out.get(2), "Full month", regular, 9.5f, INK, 2);
            else {
                tag(out.get(2), l.activeDays() + " of " + l.totalDays() + " days", AMBER, AMBER_BG);
                float share = Math.min(1, (float) l.activeDays() / l.totalDays());
                out.get(2).add(new Piece(null, null, 0, null, null, Math.min(1 - share, (l.periodFrom().getDayOfMonth() - 1f) / l.totalDays()), share));
                add(out.get(2), DAY.format(l.periodFrom()) + " to " + DAY.format(l.periodTo()), regular, 8, GREY, 2);
            }
            figure(out.get(3), l.reward() ? "–" : cell(l.monthlyRate(), l.currency()), regular, 9.5f, 3);
            figure(out.get(4), cell(l.amount(), l.currency()), bold, 10, 4);
            return out;
        }

        void add(List<Piece> cell, String t, PDFont f, float size, Color c, int col) {
            if (t == null || t.isBlank()) return;
            for (String l : wrap(t, f, size, SHARES[col] * CONTENT_W - 10)) cell.add(new Piece(l, f, size, c, null, 0, 0));
        }

        void tag(List<Piece> cell, String t, Color c, Color bg) { cell.add(new Piece(t, bold, 7.5f, c, bg, 0, 0)); }

        /** An amount never wraps: a very long one gets smaller instead. */
        void figure(List<Piece> cell, String t, PDFont f, float size, int col) {
            while (size > 6 && width(t, f, size) > SHARES[col] * CONTENT_W - 6) size -= .5f;
            cell.add(new Piece(t, f, size, INK, null, 0, 0));
        }

        float height(List<Piece> cell) { float h = 0; for (Piece q : cell) h += q.height(); return h; }

        void draw(List<Piece> cell, float mid, float top) throws IOException {
            for (Piece q : cell) {
                if (q.text() == null) {
                    round(mid - 34, top - 6, 68, 4, 2, LINE);
                    round(mid - 34 + 68 * q.from(), top - 6, Math.max(4, 68 * q.share()), 4, 2, AMBER_BAR);
                } else {
                    float w = width(q.text(), q.font(), q.size());
                    if (q.tag() != null) round(mid - w / 2 - 6, top - q.size() - 5, w + 12, q.size() + 4.5f, (q.size() + 4.5f) / 2, q.tag());
                    text(q.text(), q.font(), q.size(), mid - w / 2, top - q.size() - (q.tag() != null ? 1.6f : 0), q.color());
                }
                top -= q.height();
            }
        }

        void total() throws IOException {
            y -= TOTAL_H - 50;
            round(M, y - 50, CONTENT_W, 50, 8, NAVY);
            float bottom = y - 50;
            y -= 9;
            centred("Total", regular, 9.5f, Color.WHITE, CONTENT_W - 20);
            y -= 1;
            centred(amount(p.total(), cur), bold, 17, Color.WHITE, CONTENT_W - 20);
            y = bottom;
        }

        void notes() throws IOException {
            y -= 12;
            for (String l : notes) centred(l, regular, 8, GREY, CONTENT_W);
        }

        void footers() throws IOException {
            int total = pages.size();
            for (int i = 0; i < total; i++) {
                try (PDPageContentStream f = new PDPageContentStream(doc, pages.get(i), PDPageContentStream.AppendMode.APPEND, true, true)) {
                    String t = s.companyName() + " · " + (number == null ? "Draft invoice" : "Invoice " + number) + " · " + month + " · Page " + (i + 1) + " of " + total;
                    put(f, t, regular, 7.5f, MID - width(t, regular, 7.5f) / 2, M - 6, GREY);
                }
            }
        }

        // ------------------------------------------------------------ drawing primitives

        void newPage() throws IOException {
            if (cs != null) cs.close();
            PDPage page = new PDPage(PDRectangle.A4);
            doc.addPage(page);
            pages.add(page);
            cs = new PDPageContentStream(doc, page);
            y = H - M;
        }

        /** Centred text, wrapped to the width; moves down, to a new page when the text no longer fits. */
        void centred(String t, PDFont f, float size, Color c, float maxW) throws IOException {
            for (String l : wrap(t, f, size, maxW)) {
                if (y - size - 4 < BOTTOM) newPage();
                text(l, f, size, MID - width(l, f, size) / 2, y - size, c);
                y -= size + 4;
            }
        }

        void text(String t, PDFont f, float size, float x, float y0, Color c) throws IOException { put(cs, t, f, size, x, y0, c); }

        void rect(float x, float y0, float w, float h, Color c) throws IOException {
            cs.setNonStrokingColor(c);
            cs.addRect(x, y0, w, h);
            cs.fill();
        }

        void round(float x, float y0, float w, float h, float r, Color c) throws IOException {
            r = Math.min(r, Math.min(w, h) / 2);
            float k = r * .4477f, r2 = x + w, t = y0 + h;   // k: how far a curve's handle stays from the corner
            cs.setNonStrokingColor(c);
            cs.moveTo(x + r, y0);
            cs.lineTo(r2 - r, y0); cs.curveTo(r2 - k, y0, r2, y0 + k, r2, y0 + r);
            cs.lineTo(r2, t - r); cs.curveTo(r2, t - k, r2 - k, t, r2 - r, t);
            cs.lineTo(x + r, t); cs.curveTo(x + k, t, x, t - k, x, t - r);
            cs.lineTo(x, y0 + r); cs.curveTo(x, y0 + k, x + k, y0, x + r, y0);
            cs.fill();
        }

        /** The heading names the currency; a cell only does when the invoice has several. */
        String cell(BigDecimal v, String c) { return cur.isEmpty() ? amount(v, c) : money(v); }

        PDImageXObject logo() {
            String url = s.logoDataUrl();
            if (url == null || !url.startsWith("data:image/")) return null;
            try {
                int comma = url.indexOf(',');
                byte[] bytes = Base64.getDecoder().decode(url.substring(comma + 1));
                return PDImageXObject.createFromByteArray(doc, bytes, "logo");
            } catch (Exception e) {
                return null; // e.g. SVG logos can't be embedded; the company name is still shown
            }
        }
    }

    // ================================================================== text helpers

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
            // a single word wider than the column: split it
            String rest = word;
            while (width(rest, f, size) > maxW && rest.length() > 1) {
                int k = rest.length() - 1;
                while (k > 1 && width(rest.substring(0, k), f, size) > maxW) k--;
                int code = rest.lastIndexOf('_', k - 1);   // codes such as FRONTEND_CASH_JR break after an underscore
                if (code > 0) k = code + 1;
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
        String s = t;
        while (s.length() > 1 && width(s + "...", f, size) > maxW) s = s.substring(0, s.length() - 1);
        return s + "...";
    }

    private static List<String> lines(String s) {
        if (s == null || s.isBlank()) return List.of();
        return Arrays.stream(s.split("\\r?\\n")).map(String::trim).filter(l -> !l.isEmpty()).toList();
    }

    private static String nz(String s) { return s == null ? "" : s; }

    private static String money(BigDecimal v) {
        DecimalFormat f = new DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(Locale.ENGLISH));
        return v == null ? "-" : f.format(v);
    }

    private static String amount(BigDecimal v, String currency) { return currency == null || currency.isEmpty() ? money(v) : currency + " " + money(v); }
}
