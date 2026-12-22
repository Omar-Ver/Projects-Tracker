package com.poms.service;

import com.poms.domain.Permission;
import com.poms.security.Access;
import com.poms.web.dto.DashboardDtos.*;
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
import java.time.YearMonth;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.function.Function;

/** The Dashboard on one A4 page (landscape), with the same figures, filters and permissions as on screen. */
@Service
public class DashboardPdfService {

    public record Pdf(String name, byte[] bytes) {}

    private static final float W = PDRectangle.A4.getHeight(), H = PDRectangle.A4.getWidth(), M = 30, CW = W - 2 * M;
    private static final Color NAVY = new Color(0x0A, 0x22, 0x40), CYAN = new Color(0x00, 0xA3, 0xE0), GREY = new Color(0x64, 0x74, 0x8B),
            LINE = new Color(0xE2, 0xE8, 0xF0), BG = new Color(0xF8, 0xFA, 0xFC), INK = new Color(0x0F, 0x17, 0x2A),
            NET = new Color(0x02, 0x84, 0xC7), SALARY = new Color(0x7C, 0x3A, 0xED), REWARD = new Color(0x94, 0xA3, 0xB8),
            WAITING = new Color(0xF5, 0x9E, 0x0B), PLANNED = new Color(0x8F, 0xC9, 0xE8), GREEN = new Color(0x04, 0x78, 0x57), RED = new Color(0xBE, 0x12, 0x3C);
    private static final DateTimeFormatter D = DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH), MY = DateTimeFormatter.ofPattern("MMMM yyyy", Locale.ENGLISH),
            MON = DateTimeFormatter.ofPattern("MMM", Locale.ENGLISH);

    private final DashboardService dashboard;
    private final OverviewService overview;
    private final SettingsService settings;
    private final PDFont regular = new PDType1Font(Standard14Fonts.FontName.HELVETICA), bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);

    public DashboardPdfService(DashboardService dashboard, OverviewService overview, SettingsService settings) {
        this.dashboard = dashboard; this.overview = overview; this.settings = settings;
    }

    public Pdf render(DashboardFilter f, String view) {
        // checks that the summary is ticked for this user
        LocalDate today = overview.money(f, null).today();
        YearMonth at;
        try { at = f.month() == null || f.month().isBlank() ? YearMonth.from(today) : YearMonth.parse(f.month().trim()); }
        catch (Exception e) { at = YearMonth.from(today); }
        // the month only picks what the revenue card shows
        DashboardFilter plain = new DashboardFilter(f.q(), f.poNumber(), f.project(), f.lineItem(), f.employeeId(), f.status(), null, f.spoc(), f.client());
        MoneyYear money = overview.money(plain, at.getYear());
        Overview o = overview.overview(plain);
        DashboardResponse d = dashboard.build(plain);
        try (PDDocument doc = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            PDPage page = new PDPage(new PDRectangle(W, H));
            doc.addPage(page);
            try (PDPageContentStream cs = new PDPageContentStream(doc, page)) { new Sheet(doc, cs, plain, view, at, money, o, d, settings.get()).draw(); }
            doc.getDocumentInformation().setTitle("Dashboard " + D.format(today));
            doc.save(out);
            return new Pdf("Dashboard " + today + ".pdf", out.toByteArray());
        } catch (IOException e) { throw new UncheckedIOException(e); }
    }

    private final class Sheet {
        final PDDocument doc; final PDPageContentStream cs; final DashboardFilter f; final String view; final YearMonth at;
        final MoneyYear money; final Overview o; final DashboardResponse d; final SettingsDto s;
        /** The one currency of everything shown, or null: amounts in different currencies are never added into one figure without saying so. */
        final String cur;
        final Set<String> curs = new TreeSet<>();

        Sheet(PDDocument doc, PDPageContentStream cs, DashboardFilter f, String view, YearMonth at, MoneyYear money, Overview o, DashboardResponse d, SettingsDto s) {
            this.doc = doc; this.cs = cs; this.f = f; this.view = view; this.at = at; this.money = money; this.o = o; this.d = d; this.s = s;
            money.months().forEach(m -> curs.addAll(m.revenue().keySet()));
            o.runOuts().forEach(r -> curs.add(nz(r.currency())));
            d.purchaseOrders().forEach(p -> curs.add(nz(p.currency())));
            cur = curs.size() == 1 ? curs.iterator().next() : curs.isEmpty() ? s.currency() : null;
        }

        void draw() throws IOException {
            float y = head();
            float left = CW * 0.62f, gap = 12, right = CW - left - gap, h1 = 178;
            revenue(M, y, left, h1);
            budget(M + left + gap, y, right, h1);
            y -= h1 + 12;
            float third = (CW - 2 * gap) / 3, h2 = 104;
            team(M, y, third, h2);
            runOut(M + third + gap, y, third, h2);
            dates(M + 2 * (third + gap), y, third, h2);
            y -= h2 + 12;
            table(y, y - M - 14);
            text("Generated from " + nz(s.companyName()) + " on " + D.format(LocalDate.now()) + ". Figures as of " + D.format(o.today()) + ".", regular, 7, M, M - 8, GREY);
        }

        float head() throws IOException {
            float top = H - M, x = M;
            PDImageXObject logo = logo();
            if (logo != null) {
                float h = 30, w = logo.getWidth() * h / logo.getHeight();
                if (w > 110) { w = 110; h = logo.getHeight() * w / logo.getWidth(); }
                cs.drawImage(logo, M, top - h, w, h);
                x += w + 10;
            }
            text(fit("Dashboard", bold, 16, 300), bold, 16, x, top - 13, NAVY);
            text(fit(nz(s.companyName()) + " · as of " + D.format(o.today()), regular, 9, 330), regular, 9, x, top - 26, GREY);
            List<String> on = new ArrayList<>();
            filter(on, "Client", f.client()); filter(on, "Project", f.project()); filter(on, "PO", f.poNumber()); filter(on, "SPOC", f.spoc()); filter(on, "Status", f.status());
            filter(on, "Line", f.lineItem()); filter(on, "Employee", f.employeeId()); filter(on, "Search", f.q());
            right(fit(on.isEmpty() ? "All clients and POs" : String.join(" · ", on), regular, 9, 360), regular, 9, W - M, top - 13, GREY);
            if (cur == null) right("Several currencies (" + String.join(", ", curs) + "): amounts are not converted", regular, 8, W - M, top - 25, RED);
            rect(M, top - 40, CW, 2.5f, CYAN);
            return top - 52;
        }

        void filter(List<String> on, String label, String v) { if (v != null && !v.isBlank()) on.add(label + ": " + v.trim().replace(",", ", ")); }

        void revenue(float x, float y, float w, float h) throws IOException {
            int from = 1, to = 12;
            String label = at.getYear() + (at.getYear() == o.today().getYear() ? " so far" : "");
            if (view.equals("q")) { int q = (at.getMonthValue() - 1) / 3; from = q * 3 + 1; to = from + 2; label = "Q" + (q + 1) + " " + at.getYear(); }
            else if (!view.equals("y")) { from = to = at.getMonthValue(); label = MY.format(at); }
            final int a = from, b = to;
            box(x, y, w, h, "Revenue · " + label);
            Map<String, BigDecimal> rev = total(a, b, MoneyMonth::revenue), sal = total(a, b, MoneyMonth::salaries), rew = total(a, b, MoneyMonth::rewards);
            boolean net = money.months().get(0).salaries() != null;
            text(fit(amounts(rev), bold, 17, w * 0.5f), bold, 17, x + 12, y - 38, INK);
            if (net) {
                Map<String, BigDecimal> n = new TreeMap<>();
                rev.forEach((c, v) -> n.put(c, v.subtract(rew.getOrDefault(c, BigDecimal.ZERO)).subtract(sal.getOrDefault(c, BigDecimal.ZERO))));
                figure(x + w * 0.54f, y - 27, w * 0.22f, "Salaries", amounts(sal), SALARY);
                figure(x + w * 0.77f, y - 27, w * 0.21f, "Net revenue", amounts(n), NET);
            }
            // the bars: one currency only, two can't share an axis
            if (cur == null) { text("The monthly chart is shown when the figures are in one currency.", regular, 8, x + 12, y - 70, GREY); return; }
            BigDecimal target = money.targets() == null ? null : money.targets().get(cur);
            double max = money.months().stream().mapToDouble(m -> of(m.revenue())).max().orElse(0);
            if (target != null) max = Math.max(max, target.doubleValue());
            float bx = x + 12, bw = w - 24, base = y - h + 24, bh = h - 86, step = bw / 12;
            cs.setStrokingColor(LINE); cs.setLineWidth(0.7f); cs.moveTo(bx, base); cs.lineTo(bx + bw, base); cs.stroke();
            for (int i = 0; i < 12; i++) {
                MoneyMonth m = money.months().get(i);
                double r = of(m.revenue()), sv = net ? of(m.salaries()) : 0, rw = net ? of(m.rewards()) : 0;
                float k = max <= 0 ? 0 : (float) (bh / max), cx = bx + i * step + step * 0.22f, cw = step * 0.56f, cy = base;
                double wt = of(m.waiting());
                if (m.planned()) rect(cx, cy, cw, (float) r * k, PLANNED);
                else if (net && r - rw >= sv) {
                    rect(cx, cy, cw, (float) sv * k, SALARY); cy += (float) sv * k;
                    rect(cx, cy, cw, (float) (r - rw - sv) * k, NET); cy += (float) (r - rw - sv) * k;
                    rect(cx, cy, cw, (float) rw * k, REWARD);
                } else rect(cx, cy, cw, (float) r * k, NET);
                // work without a running PO: the amber strip at the side of the bar, as high as its share
                if (wt > 0) rect(cx + cw + 1, base, 2.5f, (float) wt * k, WAITING);
                boolean on = i + 1 >= a && i + 1 <= b;
                String mon = MON.format(YearMonth.of(at.getYear(), i + 1));
                PDFont mf = on && !view.equals("y") ? bold : regular;
                text(mon, mf, 7, bx + i * step + (step - width(mon, mf, 7)) / 2, base - 9, on ? INK : GREY);
                if (r > 0) { String v = compact(r); text(v, regular, 6, bx + i * step + (step - width(v, regular, 6)) / 2, base + (float) r * k + 2.5f, GREY); }
            }
            if (target != null && max > 0) {
                float ty = base + (float) (target.doubleValue() / max * bh);
                cs.setStrokingColor(RED); cs.setLineWidth(0.8f); cs.setLineDashPattern(new float[]{3, 2}, 0);
                cs.moveTo(bx, ty); cs.lineTo(bx + bw, ty); cs.stroke(); cs.setLineDashPattern(new float[]{}, 0);
            }
            List<String> key = new ArrayList<>();
            if (target != null) key.add("Dashed line: target " + compact(target.doubleValue()) + " a month");
            if (money.months().stream().anyMatch(m -> m.planned() && of(m.revenue()) > 0)) key.add("Pale bars: planned");
            if (money.months().stream().anyMatch(m -> of(m.waiting()) > 0)) key.add("Amber: included, but with no running PO");
            if (net && money.months().stream().anyMatch(m -> of(m.rewards()) > 0)) key.add("Grey: rewards passed on");
            text(fit(String.join(" · ", key), regular, 7, bw), regular, 7, bx, y - h + 6, GREY);
        }

        Map<String, BigDecimal> total(int a, int b, Function<MoneyMonth, Map<String, BigDecimal>> what) {
            Map<String, BigDecimal> out = new TreeMap<>();
            for (int i = a - 1; i < b; i++) {
                MoneyMonth m = money.months().get(i);
                if (view.equals("y") && m.planned()) continue;   // the year so far
                if (what.apply(m) != null) what.apply(m).forEach((c, v) -> out.merge(c, v, BigDecimal::add));
            }
            return out;
        }

        double of(Map<String, BigDecimal> m) { return m == null || m.get(cur) == null ? 0 : m.get(cur).doubleValue(); }

        void budget(float x, float y, float w, float h) throws IOException {
            box(x, y, w, h, "PO budget · " + d.totals().poCount() + " PO" + (d.totals().poCount() == 1 ? "" : "s"));
            Metrics m = d.totals().metrics();
            text(fit(unit() + full(m.remaining()), bold, 17, w - 24), bold, 17, x + 12, y - 38, m.remaining().signum() < 0 ? RED : INK);
            text(fit("left of " + full(m.totalValue()), regular, 8, w - 24), regular, 8, x + 12, y - 50, GREY);
            BigDecimal planned = m.committed().subtract(m.utilized());
            double t = Math.max(m.totalValue().doubleValue(), m.committed().doubleValue());
            float bw = w - 24, u = t <= 0 ? 0 : (float) (m.utilized().doubleValue() / t * bw), p = t <= 0 ? 0 : (float) (planned.doubleValue() / t * bw);
            rect(x + 12, y - 70, bw, 9, LINE); rect(x + 12, y - 70, u, 9, NET); rect(x + 12 + u, y - 70, p, 9, PLANNED);
            row(x, y - 90, w, NET, "Used so far (" + m.utilizationPct() + "%)", full(m.utilized()), INK);
            row(x, y - 106, w, PLANNED, "Planned to PO end", full(planned), INK);
            row(x, y - 122, w, LINE, "Free after plan", full(m.remainingAfterPlan()), m.remainingAfterPlan().signum() < 0 ? RED : GREEN);
            RunOut r = o.runOuts().stream().filter(RunOut::beforeEnd).findFirst().orElse(null);
            text(fit(r == null ? "At today's spending, every PO's money lasts to its end date." : r.poNumber() + " runs out around " + D.format(r.lastsUntil()) + ", before it ends.", regular, 7.5f, w - 24),
                    regular, 7.5f, x + 12, y - h + 12, r == null ? GREY : RED);
        }

        void team(float x, float y, float w, float h) throws IOException {
            box(x, y, w, h, "Team");
            Metrics m = d.totals().metrics();
            float c = (w - 24) / 3;
            String[] l = {"Active", "Resigning", "Open positions"};
            WaitingPeople wp = d.totals().waiting();
            long[] v = {m.activeEmployees() + wp.active(), m.resigningEmployees() + wp.resigning(), m.openVacancies()};
            long noPo = wp.active() + wp.resigning() + wp.poEnded();
            if (noPo > 0) text(fit("Of these, " + noPo + (noPo == 1 ? " has" : " have") + " no running PO", regular, 8, w - 24), regular, 8, x + 12, y - 70, GREY);
            for (int i = 0; i < 3; i++) { text(String.valueOf(v[i]), bold, 18, x + 12 + i * c, y - 42, INK); text(l[i], regular, 8, x + 12 + i * c, y - 54, GREY); }
            Map<String, BigDecimal> missed = new TreeMap<>();
            o.seats().stream().filter(a -> a.missed() != null && a.missed().signum() > 0).forEach(a -> missed.merge(a.currency() == null ? s.currency() : a.currency(), a.missed(), BigDecimal::add));
            if (!missed.isEmpty()) text(fit("Open positions could have billed " + amounts(missed), regular, 8, w - 24), regular, 8, x + 12, y - h + 14, INK);
        }

        void runOut(float x, float y, float w, float h) throws IOException {
            box(x, y, w, h, "How long the money lasts");
            float ry = y - 34;
            if (o.runOuts().isEmpty()) text("No open POs.", regular, 8, x + 12, ry, GREY);
            for (RunOut r : o.runOuts().stream().limit(5).toList()) {
                String v = r.lastsUntil() == null ? "nothing billed now" : r.beforeEnd() ? "until " + D.format(r.lastsUntil()) : "to the PO end";
                right(v, bold, 8, x + w - 12, ry, r.beforeEnd() ? RED : INK);
                text(fit(r.poNumber(), regular, 8, w - 34 - width(v, bold, 8)), regular, 8, x + 12, ry, INK);
                ry -= 14;
            }
        }

        void dates(float x, float y, float w, float h) throws IOException {
            box(x, y, w, h, "Coming up");
            float ry = y - 34;
            if (o.upcoming().isEmpty()) text("Nothing ahead.", regular, 8, x + 12, ry, GREY);
            for (Upcoming u : o.upcoming().stream().limit(5).toList()) {
                text(D.format(u.date()), bold, 8, x + 12, ry, INK);
                text(fit(u.title(), regular, 8, w - 90), regular, 8, x + 72, ry, INK);
                ry -= 14;
            }
        }

        /** Projects, as many as fit, then a total of all of them. */
        void table(float y, float room) throws IOException {
            if (!Access.can(Permission.SEE_DASH_PROJECTS) || d.projects().isEmpty()) return;
            float[] at = {0, 0.40f, 0.55f, 0.70f, 0.85f};
            float rh = 14, top = y - 10;
            rect(M, y - 15, CW, 15, BG);
            text("Project", bold, 8, M + 8, top, GREY);
            String[] heads = {"PO value", "Used", "Left", "People"};
            for (int i = 0; i < 4; i++) right(heads[i] + (i < 3 && cur != null ? " (" + cur + ")" : ""), bold, 8, M + CW * (i == 3 ? 1 : at[i + 2]) - 8, top, GREY);
            int fit = Math.max(1, (int) ((room - 15 - rh) / rh));
            List<ProjectRow> all = d.projects();
            boolean more = all.size() > fit;
            List<ProjectRow> shown = more ? all.stream().sorted(Comparator.comparing((ProjectRow p) -> p.metrics().totalValue()).reversed()).limit(Math.max(1, fit - 1)).toList() : all;
            float ry = y - 15;
            for (ProjectRow p : shown) { line(ry, rh, at, p.projectName() + (p.clientName() == null || p.clientName().isBlank() ? "" : " · " + p.clientName()), p.metrics(), p.waitingForPo(), p.metrics().openVacancies(), regular); ry -= rh; }
            if (more) { text("and " + (all.size() - shown.size()) + " more project" + (all.size() - shown.size() == 1 ? "" : "s") + ", counted in the total", regular, 8, M + 8, ry - 10, GREY); ry -= rh; }
            line(ry, rh, at, "Total · " + d.totals().poCount() + " POs", d.totals().metrics(), d.totals().waiting().active() + d.totals().waiting().resigning(),
                    d.totals().metrics().openVacancies() - d.totals().openWithoutPo(), bold);   // as the rows: those not on a PO are in no row
        }

        void line(float y, float h, float[] at, String name, Metrics m, long noPo, long open, PDFont font) throws IOException {
            float b = y - 10;
            text(fit(name, font, 8, CW * at[1] - 16), font, 8, M + 8, b, INK);
            right(full(m.totalValue()), font, 8, M + CW * at[2] - 8, b, INK);
            right(full(m.utilized()) + "  " + m.utilizationPct() + "%", font, 8, M + CW * at[3] - 8, b, INK);
            right(full(m.remaining()), font, 8, M + CW * at[4] - 8, b, m.remaining().signum() < 0 ? RED : INK);
            right(m.activeEmployees() + m.resigningEmployees() + (noPo > 0 ? " + " + noPo + " no PO" : "") + (open > 0 ? " + " + open + " open" : ""), font, 8, M + CW - 8, b, INK);
            rect(M, y - h, CW, 0.5f, LINE);
        }

        // ---------------------------------------------------------------- drawing

        void box(float x, float y, float w, float h, String title) throws IOException {
            cs.setStrokingColor(LINE); cs.setLineWidth(0.8f); cs.addRect(x, y - h, w, h); cs.stroke();
            text(fit(title, bold, 9, w - 24), bold, 9, x + 12, y - 16, GREY);
        }
        void figure(float x, float y, float w, String label, String v, Color c) throws IOException {
            rect(x, y - 1, 6, 6, c); text(label, regular, 8, x + 9, y, GREY); text(fit(v, bold, 10, w), bold, 10, x, y - 13, INK);
        }
        void row(float x, float y, float w, Color c, String label, String v, Color ink) throws IOException {
            rect(x + 12, y - 1, 7, 7, c); text(label, regular, 8.5f, x + 24, y, INK); right(v, bold, 8.5f, x + w - 12, y, ink);
        }
        void rect(float x, float y, float w, float h, Color c) throws IOException { if (w <= 0 || h <= 0) return; cs.setNonStrokingColor(c); cs.addRect(x, y, w, h); cs.fill(); }
        void text(String t, PDFont font, float size, float x, float y, Color c) throws IOException {
            if (t == null || t.isEmpty()) return;
            cs.beginText(); cs.setFont(font, size); cs.setNonStrokingColor(c); cs.newLineAtOffset(x, y); cs.showText(ReportPdfService.safe(t, font)); cs.endText();
        }
        void right(String t, PDFont font, float size, float x, float y, Color c) throws IOException { text(t, font, size, x - width(t, font, size), y, c); }
        String fit(String t, PDFont font, float size, float w) {
            if (width(t, font, size) <= w) return t;
            while (t.length() > 1 && width(t + "...", font, size) > w) t = t.substring(0, t.length() - 1);
            return t + "...";
        }
        float width(String t, PDFont font, float size) {
            try { return font.getStringWidth(ReportPdfService.safe(t, font)) / 1000f * size; } catch (IOException e) { return t.length() * size * 0.5f; }
        }
        String unit() { return cur == null ? "" : cur + " "; }
        String amounts(Map<String, BigDecimal> m) {
            if (m.isEmpty()) return unit() + "0";
            StringJoiner j = new StringJoiner(" + ");
            m.forEach((c, v) -> j.add((c.isEmpty() ? s.currency() : c) + " " + full(v)));
            return j.toString();
        }
        PDImageXObject logo() {
            String url = s.logoDataUrl();
            if (url == null || !url.startsWith("data:image/")) return null;
            try { return PDImageXObject.createFromByteArray(doc, Base64.getDecoder().decode(url.substring(url.indexOf(',') + 1)), "logo"); }
            catch (Exception e) { return null; }   // e.g. an SVG logo can't be embedded
        }
    }

    private static String full(BigDecimal v) { return new DecimalFormat("#,##0", DecimalFormatSymbols.getInstance(Locale.ENGLISH)).format(v); }
    private static String compact(double v) {
        DecimalFormat one = new DecimalFormat("0.#", DecimalFormatSymbols.getInstance(Locale.ENGLISH));
        return v >= 1e6 ? one.format(v / 1e6) + "M" : v >= 1e3 ? one.format(v / 1e3) + "K" : one.format(v);
    }
    private static String nz(String s) { return s == null ? "" : s; }
}
