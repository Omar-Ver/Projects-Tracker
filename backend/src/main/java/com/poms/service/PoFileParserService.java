package com.poms.service;

import com.poms.common.ApiException;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.ss.usermodel.*;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads a purchase order file and returns the fields for the New PO form. Nothing is saved and nothing leaves the
 * server. Supported: Ariba / SAP Business Network POs saved as .htm/.html or .pdf, and Excel/CSV line lists.
 *
 * <p>Short instructions (one per line or separated by ";") steer the reading:</p>
 * <ul>
 *   <li>{@code po 1600492771}, {@code currency EGP}, {@code project E-Shop}, {@code spoc Mostafa Hassan}, {@code spoc email x@y.com}</li>
 *   <li>{@code start 2026-04-01}, {@code end 2026-12-31} (also 01/04/2026 or 1 Apr 2026), {@code months 9}</li>
 *   <li>{@code skip line 5} / {@code skip lines 5,7-9}, {@code only lines 1-10}</li>
 *   <li>{@code description = part} (Part # / code) or {@code description = description} (the line's description text)</li>
 *   <li>{@code headcount = qty} (the Qty is already the headcount; default: headcount = Qty ÷ PO months)</li>
 * </ul>
 */
@Service
public class PoFileParserService {

    public record ParsedLine(String lineNumber, String partNumber, String description, BigDecimal qty, String unit,
                             BigDecimal unitPrice, BigDecimal subtotal, BigDecimal headcount, LocalDate needBy) {}

    public record ParsedPo(String fileName, String format, String poNumber, String currency, LocalDate startDate, LocalDate endDate,
                           Integer months, String projectName, String spocName, String spocEmail, BigDecimal total,
                           BigDecimal linesTotal, List<ParsedLine> lines, List<String> applied, List<String> warnings) {}

    private static final String MONEY = "([0-9][0-9,]*(?:\\.[0-9]+)?)";
    private static final String DATE_WORDS = "(\\d{1,2} [A-Za-z]{3,9} \\d{4})";
    /** Ariba line row: "1 ANDROID_ESHOP_JR1 Material 18 (EA) 1 Jun 2027 58,626.22 EGP 1,055,271.96 EGP" */
    private static final Pattern ARIBA_LINE = Pattern.compile(
            "(?<![\\w.,])(\\d{1,5}) (\\S+) (?:(?:Material|Service|Goods|Services|Limit)\\s+)?(?:\\S+ )?" + MONEY
                    + " \\(([A-Za-z0-9 ]{1,12})\\) (?:" + DATE_WORDS + " )?" + MONEY + " ([A-Z]{3}) " + MONEY + " ([A-Z]{3})");

    public ParsedPo parse(MultipartFile file, String instructions) {
        if (file == null || file.isEmpty()) throw ApiException.rule("Choose a file to read.", Map.of("file", "No file was uploaded."));
        String name = Optional.ofNullable(file.getOriginalFilename()).orElse("file");
        String lower = name.toLowerCase(Locale.ROOT);
        byte[] bytes;
        try { bytes = file.getBytes(); } catch (Exception ex) { throw ApiException.rule("Could not read the file."); }
        Instructions ins = Instructions.parse(instructions);
        if (lower.endsWith(".xlsx") || lower.endsWith(".xls") || lower.endsWith(".csv")) return fromTable(name, lower, bytes, ins);
        String text;
        String format;
        if (lower.endsWith(".pdf")) {
            try (PDDocument doc = Loader.loadPDF(bytes)) { text = new PDFTextStripper().getText(doc); }
            catch (Exception ex) { throw ApiException.rule("Could not read the PDF.", Map.of("file", "The PDF looks damaged or protected.")); }
            format = "PDF";
        } else if (lower.endsWith(".htm") || lower.endsWith(".html") || lower.endsWith(".txt") || lower.endsWith(".mht")) {
            text = htmlToText(new String(bytes, StandardCharsets.UTF_8));
            format = lower.endsWith(".txt") ? "Text" : "HTML";
        } else {
            throw ApiException.rule("Unsupported file type.", Map.of("file", "Use an Ariba PO saved as .htm/.html or .pdf, or an Excel/CSV line list."));
        }
        return fromText(name, format, text, ins);
    }

    // ------------------------------------------------------------------ Ariba-style text (HTML / PDF)

    ParsedPo fromText(String fileName, String format, String raw, Instructions ins) {
        String text = raw.replace(' ', ' ').replaceAll("[ \\t\\r\\f]+", " ");
        String flat = text.replaceAll("\\s*\\n\\s*", " ").trim();
        List<String> warnings = new ArrayList<>();

        String po = first(flat, "Purchase Order\\s*(?:\\([A-Za-z ]+\\))?\\s*(\\d{6,})", "PO\\s*(?:No\\.?|Number|#)\\s*:?\\s*(\\d{6,})", "\\b(16\\d{8})\\b");
        String currency = first(flat, "Amount:\\s*" + MONEY + "\\s*([A-Z]{3})", "Total Cost with Tax/ PO Value:\\s*" + MONEY + "\\s*([A-Z]{3})");
        BigDecimal total = money(first(flat, "Total Cost with Tax/ PO Value:\\s*" + MONEY, "Amount:\\s*" + MONEY, "Sub-total:\\s*" + MONEY));
        String spocName = first(flat, "Requester Name:\\s*(.+?)\\s+Requester Email:", "Deliver To\\s+(.+?)\\s{1,}(?:Self Service|Line Items)");
        String spocEmail = first(flat, "Requester Email:\\s*([\\w.+-]+@[\\w.-]+)");

        List<ParsedLine> lines = new ArrayList<>();
        Matcher m = ARIBA_LINE.matcher(flat);
        List<int[]> spans = new ArrayList<>();
        List<String[]> rows = new ArrayList<>();
        while (m.find()) {
            spans.add(new int[]{m.start(), m.end()});
            rows.add(new String[]{m.group(1), m.group(2), m.group(3), m.group(4), m.group(5), m.group(6), m.group(7), m.group(8), m.group(9)});
        }
        for (int i = 0; i < rows.size(); i++) {
            String[] r = rows.get(i);
            String after = flat.substring(spans.get(i)[1], i + 1 < spans.size() ? spans.get(i + 1)[0] : flat.length());
            String desc = first(after, "Description:\\s*(.+?)\\s+(?:Auxiliary Part ID|Classification Code|Incoterm|Line #|$)");
            if (desc == null) desc = first(after, "^\\s*(\\S+)");
            if (currency == null) currency = r[6];
            lines.add(new ParsedLine(r[0], r[1], desc == null ? r[1] : desc.trim(), money(r[2]), r[3].trim(),
                    money(r[5]), money(r[7]), null, date(r[4])));
        }
        if (lines.isEmpty()) warnings.add("No line items were recognised. The file should list lines as: line #, part #, Qty (unit), need-by date, unit price, subtotal.");
        return finish(fileName, format, po, currency, total, spocName, spocEmail, lines, ins, warnings);
    }

    // ------------------------------------------------------------------ Excel / CSV line list

    private ParsedPo fromTable(String fileName, String lower, byte[] bytes, Instructions ins) {
        List<List<String>> rows = new ArrayList<>();
        if (lower.endsWith(".csv")) {
            for (String line : new String(bytes, StandardCharsets.UTF_8).split("\\r?\\n")) rows.add(splitCsv(line));
        } else {
            try (Workbook wb = WorkbookFactory.create(new ByteArrayInputStream(bytes))) {
                Sheet sh = wb.getSheetAt(0);
                DataFormatter fmt = new DataFormatter(Locale.US);
                FormulaEvaluator ev = wb.getCreationHelper().createFormulaEvaluator();
                for (Row row : sh) {
                    List<String> cells = new ArrayList<>();
                    for (int c = 0; c < Math.max(0, row.getLastCellNum()); c++) {
                        Cell cell = row.getCell(c);
                        if (cell != null && cell.getCellType() == CellType.NUMERIC && DateUtil.isCellDateFormatted(cell))
                            cells.add(cell.getLocalDateTimeCellValue().toLocalDate().toString());
                        else if (cell != null && (cell.getCellType() == CellType.NUMERIC || cell.getCellType() == CellType.FORMULA)) {
                            try { cells.add(BigDecimal.valueOf(cell.getCellType() == CellType.FORMULA ? ev.evaluate(cell).getNumberValue() : cell.getNumericCellValue()).stripTrailingZeros().toPlainString()); }
                            catch (Exception ex) { cells.add(fmt.formatCellValue(cell, ev)); }
                        } else cells.add(cell == null ? "" : fmt.formatCellValue(cell, ev));
                    }
                    rows.add(cells);
                }
            } catch (Exception ex) { throw ApiException.rule("Could not read the spreadsheet.", Map.of("file", "Open it in Excel and save it again as .xlsx.")); }
        }
        List<String> warnings = new ArrayList<>();
        int header = -1;
        Map<String, Integer> col = new HashMap<>();
        for (int i = 0; i < Math.min(rows.size(), 30) && header < 0; i++) {
            Map<String, Integer> c = columns(rows.get(i));
            if (c.containsKey("price") && (c.containsKey("line") || c.containsKey("desc") || c.containsKey("part"))) { header = i; col = c; }
        }
        if (header < 0) throw ApiException.rule("No line table found.", Map.of("file",
                "Add a header row with at least: Line, Description (or Part #), Qty, Unit price (or Rate)."));
        List<ParsedLine> lines = new ArrayList<>();
        int auto = 0;
        for (int i = header + 1; i < rows.size(); i++) {
            List<String> r = rows.get(i);
            BigDecimal price = money(cell(r, col.get("price")));
            if (price == null) continue;
            auto += 1;
            String no = Optional.ofNullable(blank(cell(r, col.get("line")))).map(s -> s.replaceAll("\\.0+$", "")).orElse(String.valueOf(auto));
            String part = blank(cell(r, col.get("part")));
            String desc = blank(cell(r, col.get("desc")));
            lines.add(new ParsedLine(no, part, desc != null ? desc : part, money(cell(r, col.get("qty"))), blank(cell(r, col.get("unit"))),
                    price, money(cell(r, col.get("subtotal"))), money(cell(r, col.get("headcount"))), date(cell(r, col.get("needby")))));
        }
        String po = null, currency = null;
        for (int i = 0; i < header; i++) {
            String joined = String.join(" ", rows.get(i));
            if (po == null) po = first(joined, "(?i)PO\\s*(?:No\\.?|Number|#)?\\s*:?\\s*(\\d{6,})");
            if (currency == null) currency = first(joined, "\\b(EGP|USD|EUR|GBP|SAR|AED)\\b");
        }
        String format = lower.endsWith(".csv") ? "CSV" : "Excel";
        return finish(fileName, format, po, currency, null, null, null, lines, ins, warnings);
    }

    private static Map<String, Integer> columns(List<String> header) {
        Map<String, Integer> c = new HashMap<>();
        for (int i = 0; i < header.size(); i++) {
            String h = header.get(i).toLowerCase(Locale.ROOT).replaceAll("[^a-z#]", "");
            if (h.isEmpty()) continue;
            if (!c.containsKey("line") && (h.equals("line") || h.startsWith("line#") || h.startsWith("lineno") || h.startsWith("linenumber") || h.equals("item") || h.equals("lineitem"))) c.put("line", i);
            else if (!c.containsKey("part") && (h.startsWith("part") || h.equals("code") || h.equals("material") || h.equals("sku"))) c.put("part", i);
            else if (!c.containsKey("desc") && (h.startsWith("desc") || h.equals("role") || h.equals("position") || h.equals("title"))) c.put("desc", i);
            else if (!c.containsKey("headcount") && (h.startsWith("headcount") || h.equals("hc"))) c.put("headcount", i);
            else if (!c.containsKey("qty") && (h.startsWith("qty") || h.startsWith("quantity") || h.equals("units"))) c.put("qty", i);
            else if (!c.containsKey("unit") && (h.equals("unit") || h.equals("uom"))) c.put("unit", i);
            else if (!c.containsKey("price") && (h.contains("unitprice") || h.equals("price") || h.startsWith("rate") || h.contains("monthlyrate") || h.equals("unitcost"))) c.put("price", i);
            else if (!c.containsKey("subtotal") && (h.startsWith("subtotal") || h.equals("amount") || h.equals("total") || h.equals("linetotal") || h.equals("value"))) c.put("subtotal", i);
            else if (!c.containsKey("needby") && (h.startsWith("needby") || h.startsWith("deliverydate"))) c.put("needby", i);
        }
        return c;
    }

    // ------------------------------------------------------------------ instructions, headcount, checks

    private ParsedPo finish(String fileName, String format, String po, String currency, BigDecimal total, String spocName, String spocEmail,
                            List<ParsedLine> lines, Instructions ins, List<String> warnings) {
        List<String> applied = new ArrayList<>(ins.applied);
        warnings.addAll(ins.unknown.stream().map(s -> "Instruction not understood: \"" + s + "\"").toList());
        if (ins.po != null) po = ins.po;
        if (ins.currency != null) currency = ins.currency;
        if (ins.spocName != null) spocName = ins.spocName;
        if (ins.spocEmail != null) spocEmail = ins.spocEmail;

        List<ParsedLine> kept = new ArrayList<>();
        for (ParsedLine l : lines) {
            Integer n = intOrNull(l.lineNumber());
            if (n != null && ins.skip.contains(n)) continue;
            if (n != null && !ins.only.isEmpty() && !ins.only.contains(n)) continue;
            kept.add(l);
        }
        if (kept.size() < lines.size()) applied.add((lines.size() - kept.size()) + " line(s) left out");

        LocalDate start = ins.start, end = ins.end;
        Integer months = ins.months;
        if (months == null && start != null && end != null)
            months = (int) Math.max(1, ChronoUnit.MONTHS.between(start.withDayOfMonth(1), end.withDayOfMonth(1)) + 1);
        if (start != null && end == null && months != null) end = start.plusMonths(months).minusDays(1);
        if (end != null && start == null && months != null) start = end.minusMonths(months).plusDays(1).withDayOfMonth(1);

        List<ParsedLine> out = new ArrayList<>();
        boolean qtyIsHeadcount = ins.headcountIsQty;
        for (ParsedLine l : kept) {
            String desc = "part".equals(ins.description) && l.partNumber() != null ? l.partNumber() : l.description();
            BigDecimal hc = l.headcount();
            if (hc == null && l.qty() != null) {
                if (qtyIsHeadcount) hc = l.qty();
                else if (months != null) hc = l.qty().divide(BigDecimal.valueOf(months), 6, RoundingMode.HALF_UP);
            }
            out.add(new ParsedLine(l.lineNumber(), l.partNumber(), desc, l.qty(), l.unit(), l.unitPrice(), l.subtotal(),
                    hc == null ? null : hc.stripTrailingZeros(), l.needBy()));
        }
        if (months == null && !qtyIsHeadcount && out.stream().anyMatch(l -> l.headcount() == null))
            warnings.add("Set the PO start and end dates (or add the instruction \"months 9\") so headcount = Qty ÷ PO months can be worked out.");
        if (start == null || end == null) warnings.add("The file has no PO period. Enter the start and end dates (or use the instructions \"start …\" and \"end …\").");
        if (po == null) warnings.add("No PO number found. Type it in, or add the instruction \"po 1600…\".");
        for (ParsedLine l : out)
            if (l.qty() != null && l.unitPrice() != null && l.subtotal() != null
                    && l.qty().multiply(l.unitPrice()).subtract(l.subtotal()).abs().compareTo(BigDecimal.ONE) > 0)
                warnings.add("Line " + l.lineNumber() + ": Qty × unit price (" + l.qty().multiply(l.unitPrice()).setScale(2, RoundingMode.HALF_UP)
                        + ") doesn't match its subtotal (" + l.subtotal() + ").");
        BigDecimal linesTotal = out.stream().map(l -> l.subtotal() != null ? l.subtotal()
                : l.qty() != null && l.unitPrice() != null ? l.qty().multiply(l.unitPrice()) : BigDecimal.ZERO).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (total != null && kept.size() == lines.size() && linesTotal.subtract(total).abs().compareTo(BigDecimal.ONE) > 0)
            warnings.add("The lines add up to " + linesTotal.setScale(2, RoundingMode.HALF_UP) + " but the PO total is " + total + ". Some lines may not have been read.");
        return new ParsedPo(fileName, format, po, currency, start, end, months, ins.project, spocName, spocEmail, total,
                linesTotal.setScale(2, RoundingMode.HALF_UP), out, applied, warnings);
    }

    static final class Instructions {
        String po, currency, project, spocName, spocEmail, description;
        LocalDate start, end;
        Integer months;
        boolean headcountIsQty;
        final Set<Integer> skip = new TreeSet<>(), only = new TreeSet<>();
        final List<String> applied = new ArrayList<>(), unknown = new ArrayList<>();

        static Instructions parse(String text) {
            Instructions in = new Instructions();
            if (text == null) return in;
            for (String raw : text.split("[\\n;]+")) {
                String s = raw.trim();
                if (s.isEmpty()) continue;
                String l = s.toLowerCase(Locale.ROOT);
                Matcher m;
                if ((m = Pattern.compile("^po(?:\\s*(?:no\\.?|number|#))?\\s*[:=]?\\s*(\\S+)$").matcher(l)).find()) { in.po = s.replaceAll("(?i)^po(?:\\s*(?:no\\.?|number|#))?\\s*[:=]?\\s*", ""); in.applied.add("PO number " + in.po); }
                else if ((m = Pattern.compile("^currency\\s*[:=]?\\s*([a-z]{3})$").matcher(l)).find()) { in.currency = m.group(1).toUpperCase(Locale.ROOT); in.applied.add("currency " + in.currency); }
                else if ((m = Pattern.compile("^(start|from|end|to)(?:\\s*date)?\\s*[:=]?\\s*(.+)$").matcher(l)).find()) {
                    LocalDate d = date(s.substring(s.length() - m.group(2).length()));
                    if (d == null) { in.unknown.add(s); continue; }
                    if (m.group(1).equals("start") || m.group(1).equals("from")) { in.start = d; in.applied.add("start " + d); } else { in.end = d; in.applied.add("end " + d); }
                }
                else if (l.contains("month") && (m = Pattern.compile("(\\d{1,3})").matcher(l)).find()) { in.months = Integer.parseInt(m.group(1)); in.applied.add(in.months + " months"); }
                else if ((m = Pattern.compile("^(skip|exclude|ignore|only|include)\\s+lines?\\s*[:=]?\\s*([\\d,\\s-]+)$").matcher(l)).find()) {
                    Set<Integer> target = m.group(1).equals("only") || m.group(1).equals("include") ? in.only : in.skip;
                    for (String part : m.group(2).split("[,\\s]+")) {
                        if (part.isBlank()) continue;
                        String[] ab = part.split("-");
                        int a = Integer.parseInt(ab[0].trim()), b = ab.length > 1 && !ab[1].isBlank() ? Integer.parseInt(ab[1].trim()) : a;
                        for (int x = Math.min(a, b); x <= Math.max(a, b); x++) target.add(x);
                    }
                    in.applied.add((target == in.only ? "only lines " : "skip lines ") + target);
                }
                else if (l.matches("^desc(?:ription)?\\s*[:=]?\\s*(?:=\\s*)?(?:part|part ?#|part ?no\\.?|part number|code)$")) { in.description = "part"; in.applied.add("description = Part #"); }
                else if (l.matches("^desc(?:ription)?\\s*[:=]?\\s*(?:=\\s*)?(?:desc|description|text)$")) { in.description = "description"; in.applied.add("description = line description"); }
                else if (l.matches("^(?:headcount\\s*[:=]?\\s*(?:=\\s*)?(?:qty|quantity)|qty\\s*(?:is|=)\\s*headcount)$")) { in.headcountIsQty = true; in.applied.add("headcount = Qty"); }
                else if (l.matches("^headcount\\s*[:=]?\\s*(?:=\\s*)?(?:qty|quantity)\\s*/\\s*months?$")) { in.headcountIsQty = false; in.applied.add("headcount = Qty ÷ months"); }
                else if ((m = Pattern.compile("^spoc\\s+e-?mail\\s*[:=]?\\s*(\\S+@\\S+)$").matcher(l)).find()) { in.spocEmail = s.replaceAll("(?i)^spoc\\s+e-?mail\\s*[:=]?\\s*", "").trim(); in.applied.add("SPOC email"); }
                else if (l.startsWith("spoc")) { in.spocName = s.replaceAll("(?i)^spoc\\s*(?:name)?\\s*[:=]?\\s*", "").trim(); in.applied.add("SPOC " + in.spocName); }
                else if (l.startsWith("project")) { in.project = s.replaceAll("(?i)^project\\s*(?:name)?\\s*[:=]?\\s*", "").trim(); in.applied.add("project " + in.project); }
                else in.unknown.add(s);
            }
            return in;
        }
    }

    // ------------------------------------------------------------------ helpers

    static String htmlToText(String html) {
        String s = html.replaceAll("(?is)<(script|style)[^>]*>.*?</\\1>", " ")
                .replaceAll("(?i)<br\\s*/?>", "\n").replaceAll("(?i)</(p|div|tr|td|th|li|table|span)>", "\n")
                .replaceAll("<[^>]+>", " ");
        s = s.replace("&nbsp;", " ").replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'").replace("&lt;", "<").replace("&gt;", ">");
        return s;
    }

    private static String first(String text, String... patterns) {
        for (String p : patterns) {
            Matcher m = Pattern.compile(p).matcher(text);
            if (m.find()) {
                String g = m.group(m.groupCount());
                if (g != null && !g.isBlank()) return g.trim();
            }
        }
        return null;
    }

    static BigDecimal money(String s) {
        if (s == null) return null;
        String t = s.replaceAll("[^0-9.,-]", "");
        if (t.isEmpty()) return null;
        if (t.contains(",") && t.contains(".")) t = t.replace(",", "");
        else if (t.contains(",")) t = t.matches(".*,\\d{1,2}$") ? t.replace(",", ".") : t.replace(",", "");
        try { return new BigDecimal(t); } catch (NumberFormatException e) { return null; }
    }

    private static final List<DateTimeFormatter> DATES = List.of(DateTimeFormatter.ISO_LOCAL_DATE,
            DateTimeFormatter.ofPattern("d/M/uuuu"), DateTimeFormatter.ofPattern("d-M-uuuu"), DateTimeFormatter.ofPattern("d.M.uuuu"),
            DateTimeFormatter.ofPattern("d MMM uuuu", Locale.ENGLISH), DateTimeFormatter.ofPattern("d MMMM uuuu", Locale.ENGLISH),
            DateTimeFormatter.ofPattern("MMM d, uuuu", Locale.ENGLISH), DateTimeFormatter.ofPattern("MMMM d, uuuu", Locale.ENGLISH));

    static LocalDate date(String s) {
        if (s == null || s.isBlank()) return null;
        String t = s.trim();
        t = t.substring(0, 1).toUpperCase(Locale.ROOT) + t.substring(1);
        t = Pattern.compile("(\\d{1,2} )([a-z])").matcher(t).replaceAll(r -> r.group(1) + r.group(2).toUpperCase(Locale.ROOT));
        for (DateTimeFormatter f : DATES) {
            try { return LocalDate.parse(t, f); } catch (DateTimeParseException ignored) {}
        }
        return null;
    }

    private static Integer intOrNull(String s) {
        try { return s == null ? null : Integer.parseInt(s.trim()); } catch (NumberFormatException e) { return null; }
    }

    private static String cell(List<String> r, Integer i) { return i == null || i >= r.size() ? null : r.get(i); }

    private static String blank(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    private static List<String> splitCsv(String line) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean q = false;
        char sep = line.contains(";") && !line.contains(",") ? ';' : ',';
        for (int i = 0; i < line.length(); i++) {
            char c = line.charAt(i);
            if (c == '"') { if (q && i + 1 < line.length() && line.charAt(i + 1) == '"') { cur.append('"'); i++; } else q = !q; }
            else if (c == sep && !q) { out.add(cur.toString()); cur.setLength(0); }
            else cur.append(c);
        }
        out.add(cur.toString());
        return out;
    }
}
