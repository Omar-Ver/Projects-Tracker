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
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.TextStyle;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Server-side invoice PDF (A4 landscape): letterhead, invoice details, bill-to, PO summary and a detail table
 * whose header repeats on every page, with page numbers. Every column fits the page, long text wraps.
 */
@Service
public class InvoicePdfService {

    private static final float W = PDRectangle.A4.getHeight(), H = PDRectangle.A4.getWidth(); // landscape
    private static final float M = 32;                  // page margin
    private static final float CONTENT_W = W - 2 * M;
    private static final float FOOTER_H = 34;
    private static final Color NAVY = new Color(0x0A, 0x22, 0x40);
    private static final Color CYAN = new Color(0x00, 0xA3, 0xE0);
    private static final Color GREY = new Color(0x64, 0x74, 0x8B);
    private static final Color LINE = new Color(0xE2, 0xE8, 0xF0);
    private static final Color HEAD_BG = new Color(0xF1, 0xF5, 0xF9);
    private static final Color PRORATA_BG = new Color(0xFF, 0xFB, 0xEB);
    private static final Color REWARD_BG = new Color(0xEC, 0xFD, 0xF5);
    private static final Color AMBER = new Color(0xB4, 0x53, 0x09);
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH);

    // detail table: header, width, right-aligned
    private static final String[] COLS = {"#", "PO number", "Line", "Position / line item", "Employee ID", "Employee name",
            "Billing period", "Days", "Monthly rate", "Amount"};
    private static final float[] WIDTHS = {22, 66, 30, 168, 62, 150, 108, 46, 59, 67};
    private static final boolean[] RIGHT = {true, false, false, false, false, false, false, true, true, true};

    private final SettingsService settings;
    private final ProjectRepository projects;
    private final PurchaseOrderRepository orders;
    private final PDFont regular = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
    private final PDFont bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);
    private final PDFont italic = new PDType1Font(Standard14Fonts.FontName.HELVETICA_OBLIQUE);

    public InvoicePdfService(SettingsService settings, ProjectRepository projects, PurchaseOrderRepository orders) {
        this.settings = settings; this.projects = projects; this.orders = orders;
        float sum = 0; for (float w : WIDTHS) sum += w;
        if (Math.abs(sum - CONTENT_W) > 1) throw new IllegalStateException("Invoice PDF columns are " + sum + "pt, page is " + CONTENT_W);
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
                l.activeDays(), l.totalDays(), l.monthlyRate(), l.amount(), l.proRated(), l.note(), l.currency(), l.kind(), l.rewardId())).toList();
        List<PoSubtotal> subs = p.subtotals().stream().map(st -> st.projectName() != null ? st
                : new PoSubtotal(st.poNumber(), poProject.get(st.poNumber()), st.currency(), st.lines(), st.amount())).toList();
        return new InvoicePreview(p.year(), p.month(), p.periodStart(), p.periodEnd(), p.totalDays(), p.projectId(), p.projectName(),
                p.poNumber(), p.currency(), lines, subs, p.total(), p.actions(), p.issues(), p.waiting());
    }

    /** One rendering pass; keeps the current page and y position. */
    private final class Writer {
        final PDDocument doc; final InvoicePreview p; final SettingsDto s; final Map<String, String> clients;
        final String number; final Instant issuedAt; final String cur;
        PDPage page; PDPageContentStream cs; float y;
        final List<PDPage> pages = new ArrayList<>();

        Writer(PDDocument doc, InvoicePreview p, SettingsDto s, Map<String, String> clients, String number, Instant issuedAt) {
            this.doc = doc; this.p = p; this.s = s; this.clients = clients; this.number = number; this.issuedAt = issuedAt;
            this.cur = p.currency() == null || "MIXED".equals(p.currency()) ? "" : p.currency();
        }

        void write() throws IOException {
            newPage();
            letterhead();
            details();
            if (p.subtotals().size() > 1) poSummary();
            detailTable();
            notes();
            cs.close();
            footers();
        }

        // ------------------------------------------------------------ sections

        void letterhead() throws IOException {
            float top = H - M;
            float x = M;
            PDImageXObject logo = logo();
            if (logo != null) {
                float h = 40, w = logo.getWidth() * h / logo.getHeight();
                if (w > 120) { w = 120; h = logo.getHeight() * w / logo.getWidth(); }
                cs.drawImage(logo, M, top - h, w, h);
                x += w + 10;
            }
            text(s.companyName(), bold, 16, x, top - 14, NAVY);
            float ay = top - 28;
            for (String l : lines(s.companyAddress())) { text(l, regular, 8.5f, x, ay, GREY); ay -= 10.5f; }

            boolean draft = number == null;
            textRight(draft ? "DRAFT INVOICE" : "INVOICE", bold, 20, W - M, top - 16, draft ? GREY : NAVY);
            float ry = top - 32;
            if (!draft) { textRight("No. " + number, bold, 10.5f, W - M, ry, NAVY); ry -= 13; }
            textRight("Issued: " + (issuedAt == null ? "not issued yet" : D.format(issuedAt.atZone(ZoneId.systemDefault()))),
                    regular, 9, W - M, ry, GREY);
            ry -= 12;
            textRight("Generated: " + DateTimeFormatter.ofPattern("dd MMM yyyy HH:mm", Locale.ENGLISH).format(Instant.now().atZone(ZoneId.systemDefault())),
                    regular, 8, W - M, ry, GREY);

            y = Math.min(ay, ry) - 8;
            rect(M, y - 3, CONTENT_W, 3, CYAN);
            y -= 16;
        }

        void details() throws IOException {
            Set<String> projectNames = p.lines().stream().map(InvoiceLineDto::projectName).filter(Objects::nonNull).collect(Collectors.toCollection(LinkedHashSet::new));
            if (projectNames.isEmpty() && p.projectName() != null) projectNames.add(p.projectName());
            Set<String> clientNames = projectNames.stream().map(clients::get).filter(Objects::nonNull).collect(Collectors.toCollection(LinkedHashSet::new));
            long people = p.lines().stream().map(InvoiceLineDto::employeeId).distinct().count();
            long proRated = p.lines().stream().filter(InvoiceLineDto::proRated).count();
            long rewardLines = p.lines().stream().filter(InvoiceLineDto::reward).count();
            String month = java.time.Month.of(p.month()).getDisplayName(TextStyle.FULL, Locale.ENGLISH) + " " + p.year();

            float boxW = (CONTENT_W - 3 * 10) / 4f, boxH = 70;
            String[][] boxes = {
                    {"BILL TO", clientNames.isEmpty() ? "-" : String.join(", ", clientNames),
                            "Project" + (projectNames.size() > 1 ? "s: " : ": ") + (projectNames.isEmpty() ? "-" : String.join(", ", projectNames))},
                    {"BILLING PERIOD", month, D.format(p.periodStart()) + " - " + D.format(p.periodEnd()) + "\n" + p.totalDays() + " calendar days"},
                    {"PURCHASE ORDERS", p.poNumber() != null ? p.poNumber() : p.subtotals().size() + " PO" + (p.subtotals().size() == 1 ? "" : "s"),
                            p.subtotals().stream().limit(6).map(PoSubtotal::poNumber).collect(Collectors.joining(", "))
                            + (p.subtotals().size() > 6 ? " +" + (p.subtotals().size() - 6) + " more (see summary)" : "")},
                    {"AMOUNT DUE", money(p.total()) + (cur.isEmpty() ? "" : " " + cur),
                            p.lines().size() + " line" + (p.lines().size() == 1 ? "" : "s") + " · " + people + " employee" + (people == 1 ? "" : "s")
                                    + (proRated > 0 || rewardLines > 0 ? "\n" : "") + (proRated > 0 ? proRated + " pro-rated" : "")
                                    + (proRated > 0 && rewardLines > 0 ? " · " : "")
                                    + (rewardLines > 0 ? rewardLines + " one-time reward" + (rewardLines == 1 ? "" : "s") : "")},
            };
            for (int i = 0; i < boxes.length; i++) {
                float bx = M + i * (boxW + 10);
                rect(bx, y - boxH, boxW, boxH, i == 3 ? NAVY : HEAD_BG);
                Color fg = i == 3 ? Color.WHITE : NAVY;
                text(boxes[i][0], bold, 7.5f, bx + 8, y - 13, i == 3 ? new Color(0x8F, 0xD8, 0xF3) : CYAN);
                float ty = y - 28;
                for (String l : wrap(boxes[i][1], bold, i == 3 ? 13 : 10.5f, boxW - 16)) {
                    if (ty < y - boxH + 8) break;
                    text(l, bold, i == 3 ? 13 : 10.5f, bx + 8, ty, fg); ty -= i == 3 ? 15 : 12.5f;
                }
                for (String raw : boxes[i][2].split("\n")) {
                    for (String l : wrap(raw, regular, 8, boxW - 16)) {
                        if (ty < y - boxH + 6) break;
                        text(l, regular, 8, bx + 8, ty, i == 3 ? new Color(0xC4, 0xEB, 0xF9) : GREY); ty -= 10;
                    }
                }
            }
            y -= boxH + 16;
        }

        void poSummary() throws IOException {
            sectionTitle("Summary by purchase order");
            float[] w = {120, 260, 70, 90, CONTENT_W - 540};
            String[] h = {"PO number", "Project", "Lines", "Employees", "Amount"};
            boolean[] right = {false, false, true, true, true};
            row(h, w, right, bold, 8, HEAD_BG, NAVY);
            for (PoSubtotal st : p.subtotals()) {
                long emp = p.lines().stream().filter(l -> l.poNumber().equals(st.poNumber())).map(InvoiceLineDto::employeeId).distinct().count();
                if (y - 16 < M + FOOTER_H) { newPage(); row(h, w, right, bold, 8, HEAD_BG, NAVY); }
                row(new String[]{st.poNumber(), st.projectName(), String.valueOf(st.lines()), String.valueOf(emp), money(st.amount())},
                        w, right, regular, 8.5f, null, Color.BLACK);
            }
            if (y - 18 < M + FOOTER_H) { newPage(); row(h, w, right, bold, 8, HEAD_BG, NAVY); }
            row(new String[]{"Total", "", "", "", money(p.total()) + (cur.isEmpty() ? "" : " " + cur)}, w, right, bold, 9, null, NAVY);
            y -= 12;
        }

        void detailTable() throws IOException {
            sectionTitle("Billing details");
            if (p.lines().isEmpty()) {
                text("Nothing billable: no employees were active on the selected POs during this month.", italic, 9, M, y - 10, GREY);
                y -= 24;
                return;
            }
            tableHeader();
            int n = 0;
            String currentPo = null;
            for (int i = 0; i < p.lines().size(); i++) {
                InvoiceLineDto l = p.lines().get(i);
                currentPo = l.poNumber();
                String[] cells = {String.valueOf(++n), l.poNumber(), l.lineNumber(), nz(l.lineDescription()), l.employeeId(), l.employeeName(),
                        l.reward() ? "One-time reward" : D.format(l.periodFrom()) + " - " + D.format(l.periodTo()), l.reward() ? "-" : l.activeDays() + " / " + l.totalDays(),
                        money(l.monthlyRate()), money(l.amount())};
                List<List<String>> wrapped = new ArrayList<>();
                int maxLines = 1;
                for (int c = 0; c < cells.length; c++) {
                    List<String> ls = wrap(cells[c], c == 9 ? bold : regular, 8, WIDTHS[c] - 8);
                    wrapped.add(ls); maxLines = Math.max(maxLines, ls.size());
                }
                List<String> noteLines = l.note() == null ? List.of() : wrap((l.proRated() ? "Pro-rata: " : "") + l.note(), italic, 7, WIDTHS[5] + WIDTHS[6] - 8);
                float rowH = 6 + maxLines * 10 + noteLines.size() * 9 + (noteLines.isEmpty() ? 0 : 1);
                if (y - rowH < M + FOOTER_H + 4) { newPage(); tableHeader(); }
                if (l.reward()) rect(M, y - rowH, CONTENT_W, rowH, REWARD_BG);
                else if (l.proRated()) rect(M, y - rowH, CONTENT_W, rowH, PRORATA_BG);
                float x = M;
                for (int c = 0; c < cells.length; c++) {
                    float ty = y - 11;
                    for (String t : wrapped.get(c)) {
                        PDFont f = c == 9 ? bold : (c == 1 ? bold : regular);
                        if (RIGHT[c]) textRight(t, f, 8, x + WIDTHS[c] - 4, ty, Color.BLACK);
                        else text(t, f, 8, x + 4, ty, Color.BLACK);
                        ty -= 10;
                    }
                    x += WIDTHS[c];
                }
                if (!noteLines.isEmpty()) {
                    float nx = M + WIDTHS[0] + WIDTHS[1] + WIDTHS[2] + WIDTHS[3] + WIDTHS[4] + 4;
                    float ty = y - 11 - maxLines * 10;
                    for (String t : noteLines) { text(t, italic, 7, nx, ty, AMBER); ty -= 9; }
                }
                y -= rowH;
                hline(y, LINE);

                boolean lastOfPo = i == p.lines().size() - 1 || !p.lines().get(i + 1).poNumber().equals(currentPo);
                if (lastOfPo && p.subtotals().size() > 1) {
                    final String po = currentPo;
                    PoSubtotal st = p.subtotals().stream().filter(x2 -> x2.poNumber().equals(po)).findFirst().orElse(null);
                    if (st != null) {
                        if (y - 16 < M + FOOTER_H + 4) { newPage(); tableHeader(); }
                        text("Subtotal PO " + st.poNumber() + " (" + st.lines() + " line" + (st.lines() == 1 ? "" : "s") + ")", bold, 8, M + 4, y - 11, GREY);
                        textRight(money(st.amount()), bold, 8, W - M - 4, y - 11, GREY);
                        y -= 16;
                        hline(y, LINE);
                    }
                }
            }
            if (y - 24 < M + FOOTER_H + 4) newPage();
            rect(M, y - 22, CONTENT_W, 22, NAVY);
            text("TOTAL AMOUNT DUE", bold, 10, M + 8, y - 15, Color.WHITE);
            textRight(money(p.total()) + (cur.isEmpty() ? "" : " " + cur), bold, 11, W - M - 6, y - 15, Color.WHITE);
            y -= 34;
        }

        void notes() throws IOException {
            List<String> ls = new ArrayList<>();
            ls.add("Pro-rata = monthly rate / calendar days in the month x active days. Highlighted rows are pro-rated "
                    + "(mid-month start, re-allocation, resignation or PO end)." + (p.lines().stream().anyMatch(InvoiceLineDto::reward) ? " Green rows are one-time rewards granted by the client for this month." : ""));
            if (s.invoiceFooter() != null && !s.invoiceFooter().isBlank()) ls.addAll(lines(s.invoiceFooter()));
            for (String raw : ls) {
                for (String l : wrap(raw, regular, 8, CONTENT_W)) {
                    ensure(11);
                    text(l, regular, 8, M, y - 9, GREY);
                    y -= 11;
                }
            }
        }

        void footers() throws IOException {
            int total = pages.size();
            for (int i = 0; i < total; i++) {
                try (PDPageContentStream f = new PDPageContentStream(doc, pages.get(i), PDPageContentStream.AppendMode.APPEND, true, true)) {
                    f.setStrokingColor(LINE); f.setLineWidth(0.6f);
                    f.moveTo(M, M + 16); f.lineTo(W - M, M + 16); f.stroke();
                    String left = s.companyName() + (number == null ? " · Draft invoice " : " · Invoice " + number)
                            + " · " + java.time.Month.of(p.month()).getDisplayName(TextStyle.FULL, Locale.ENGLISH) + " " + p.year();
                    put(f, left, regular, 7.5f, M, M + 5, GREY);
                    String right = "Page " + (i + 1) + " of " + total;
                    put(f, right, regular, 7.5f, W - M - width(right, regular, 7.5f), M + 5, GREY);
                }
            }
        }

        // ------------------------------------------------------------ table helpers

        void tableHeader() throws IOException {
            ensure(30);
            rect(M, y - 18, CONTENT_W, 18, NAVY);
            float x = M;
            for (int c = 0; c < COLS.length; c++) {
                if (RIGHT[c]) textRight(COLS[c], bold, 7.5f, x + WIDTHS[c] - 4, y - 12, Color.WHITE);
                else text(COLS[c], bold, 7.5f, x + 4, y - 12, Color.WHITE);
                x += WIDTHS[c];
            }
            y -= 18;
        }

        void row(String[] cells, float[] w, boolean[] right, PDFont f, float size, Color bg, Color fg) throws IOException {
            float h = size + 8;
            if (bg != null) rect(M, y - h, CONTENT_W, h, bg);
            float x = M;
            for (int c = 0; c < cells.length; c++) {
                String t = ellipsize(nz(cells[c]), f, size, w[c] - 8);
                if (right[c]) textRight(t, f, size, x + w[c] - 4, y - h + 5, fg);
                else text(t, f, size, x + 4, y - h + 5, fg);
                x += w[c];
            }
            y -= h;
            hline(y, LINE);
        }

        void sectionTitle(String t) throws IOException {
            ensure(44);
            text(t.toUpperCase(Locale.ROOT), bold, 8.5f, M, y - 9, CYAN);
            y -= 16;
        }

        void ensure(float needed) throws IOException {
            if (y - needed < M + FOOTER_H) newPage();
        }

        void newPage() throws IOException {
            if (cs != null) cs.close();
            page = new PDPage(new PDRectangle(W, H));
            doc.addPage(page);
            pages.add(page);
            cs = new PDPageContentStream(doc, page);
            y = H - M;
            if (pages.size() > 1) {
                String head = s.companyName() + " · " + (number == null ? "Draft invoice" : "Invoice " + number) + " (continued)";
                text(head, bold, 9, M, y - 9, NAVY);
                y -= 20;
            }
        }

        // ------------------------------------------------------------ drawing primitives

        void text(String t, PDFont f, float size, float x, float y0, Color c) throws IOException { put(cs, t, f, size, x, y0, c); }

        void textRight(String t, PDFont f, float size, float right, float y0, Color c) throws IOException {
            put(cs, t, f, size, right - width(t, f, size), y0, c);
        }

        void rect(float x, float y0, float w, float h, Color c) throws IOException {
            cs.setNonStrokingColor(c);
            cs.addRect(x, y0, w, h);
            cs.fill();
        }

        void hline(float y0, Color c) throws IOException {
            cs.setStrokingColor(c); cs.setLineWidth(0.5f);
            cs.moveTo(M, y0); cs.lineTo(W - M, y0); cs.stroke();
        }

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

    @SuppressWarnings("unused")
    private static String date(LocalDate d) { return d == null ? "" : D.format(d); }
}
