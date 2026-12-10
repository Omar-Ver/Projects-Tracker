package com.poms.service;

import com.poms.service.ReportService.Column;
import com.poms.service.ReportService.ReportRequest;
import com.poms.service.ReportService.ReportResult;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * The last step of every report, so the screen, the PDF and the Excel file agree:
 * <ol>
 *   <li>columns in the order the user put them;</li>
 *   <li>rows sorted by a column (in the organized layout: each project's POs, each PO's lines... among themselves);</li>
 *   <li>details said once: a text column with the same value on every row (e.g. PO status "Active" when only active POs
 *       are listed) leaves the table and is named once under the title; in the organized layout a value shared by all of
 *       a project's POs (e.g. their SPOC) is shown on the project row only. The flat table keeps repeats elsewhere, for
 *       filtering in Excel.</li>
 * </ol>
 */
final class ReportArranger {

    private ReportArranger() {}

    static ReportResult arrange(ReportResult r, ReportRequest req) {
        boolean outline = "outline".equals(r.layout());
        List<Column> cols = new ArrayList<>(r.columns());
        List<Map<String, Object>> rows = new ArrayList<>(r.rows().size());
        for (Map<String, Object> row : r.rows()) rows.add(new LinkedHashMap<>(row));

        // ---- 1. column order: as listed in the request (the organized layout's first column stays first)
        if (req.columns() != null && !req.columns().isEmpty()) {
            List<String> order = req.columns();
            boolean pinFirst = outline && !cols.isEmpty();
            Column first = pinFirst ? cols.get(0) : null;
            List<Column> rest = new ArrayList<>(pinFirst ? cols.subList(1, cols.size()) : cols);
            // a column the report added itself (what each row is about) goes first; the rest as the user ordered them
            rest.sort(Comparator.comparingInt(c -> order.indexOf(c.key())));
            cols = new ArrayList<>();
            if (pinFirst) cols.add(first);
            cols.addAll(rest);
        }

        // ---- 2. sorting
        // a column that is not in the report (unticked after sorting by it, or not at this level) leaves the report's own order:
        // sorting by something nobody can see means nothing, and must not break the whole report
        String key = req.sortBy();
        if (key != null && !key.isBlank() && r.columns().stream().anyMatch(c -> c.key().equals(key))) {
            boolean desc = "desc".equalsIgnoreCase(req.sortDir());
            Comparator<Map<String, Object>> cmp = (a, b) -> compare(a.get(key), b.get(key), desc);
            if (outline) rows = sortOutline(rows, cmp);
            else rows.sort(cmp);
        }

        // ---- 3. say shared details once
        String subtitle = r.subtitle();
        List<String> notes = new ArrayList<>(r.notes());
        if (!Boolean.FALSE.equals(req.compact()) && rows.size() >= 2) {
            List<String> common = new ArrayList<>();
            Column label = cols.isEmpty() ? null : cols.get(0);   // the first column names each row: it always stays
            for (Column c : new ArrayList<>(cols)) {
                if (!"text".equals(c.type()) || c == label) continue;
                Object v = constant(c, rows, outline);
                if (v == null) continue;
                common.add(c.label() + ": " + v);
                cols.remove(c);
            }
            if (outline) for (Column c : cols) if ("text".equals(c.type()) && c.inherit()) liftShared(c.key(), rows);
            if (!common.isEmpty()) {
                subtitle = (subtitle == null || subtitle.isBlank() ? "" : subtitle + " · ") + String.join(" · ", common);
                notes.add("Shown once above the table, the same on every row: " + String.join(", ", common) + ".");
            }
        }
        return new ReportResult(r.title(), subtitle, cols, rows, r.totals(), notes, r.layout(), r.highlights());
    }

    /** The one value a text column has on every row it applies to, or null if it varies (or is missing somewhere). */
    private static Object constant(Column c, List<Map<String, Object>> rows, boolean outline) {
        Object only = null;
        int seen = 0;
        for (Map<String, Object> row : rows) {
            Object v = row.get(c.key());
            boolean applies = !outline || c.levels() == null || c.levels().isEmpty()
                    || (row.get("_level") instanceof Number lv && c.levels().contains(lv.intValue()));
            if (v == null || v.toString().isBlank()) {
                if (applies) return null;
                continue;
            }
            if (only == null) only = v;
            else if (!only.toString().equals(v.toString())) return null;
            seen++;
        }
        return seen >= 2 ? only : null;
    }

    /**
     * Organized layout: when every child of a row has the same value (all POs of a project have one SPOC), show it on the
     * parent row and leave the children blank. Deepest rows first, so a value can climb more than one level.
     */
    private static void liftShared(String key, List<Map<String, Object>> rows) {
        int maxLevel = rows.stream().mapToInt(ReportArranger::level).max().orElse(0);
        for (int lv = maxLevel - 1; lv >= 0; lv--) {
            for (int i = 0; i < rows.size(); i++) {
                if (level(rows.get(i)) != lv) continue;
                List<Map<String, Object>> kids = new ArrayList<>();
                for (int j = i + 1; j < rows.size() && level(rows.get(j)) > lv; j++)
                    if (level(rows.get(j)) == lv + 1) kids.add(rows.get(j));
                if (kids.isEmpty()) continue;
                Object first = kids.get(0).get(key);
                if (first == null || first.toString().isBlank()) continue;
                boolean same = kids.stream().allMatch(k -> k.get(key) != null && first.toString().equals(k.get(key).toString()));
                if (!same) continue;
                Object own = rows.get(i).get(key);
                if (own == null && kids.size() < 2) continue;   // one child: nothing repeats
                if (own != null && !own.toString().equals(first.toString())) continue;
                rows.get(i).put(key, first);
                kids.forEach(k -> k.put(key, null));
            }
        }
    }

    /** Sorts siblings among themselves at every level, keeping each row's children under it. */
    private static List<Map<String, Object>> sortOutline(List<Map<String, Object>> rows, Comparator<Map<String, Object>> cmp) {
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        sortBlock(rows, 0, rows.size(), cmp, out);
        return out;
    }

    private static void sortBlock(List<Map<String, Object>> rows, int from, int to, Comparator<Map<String, Object>> cmp, List<Map<String, Object>> out) {
        if (from >= to) return;
        int lv = level(rows.get(from));
        List<int[]> blocks = new ArrayList<>();   // [start, end) of each sibling with its descendants
        for (int i = from; i < to; ) {
            int j = i + 1;
            while (j < to && level(rows.get(j)) > lv) j++;
            blocks.add(new int[]{i, j});
            i = j;
        }
        blocks.sort((a, b) -> cmp.compare(rows.get(a[0]), rows.get(b[0])));
        for (int[] b : blocks) {
            out.add(rows.get(b[0]));
            sortBlock(rows, b[0] + 1, b[1], cmp, out);
        }
    }

    private static int level(Map<String, Object> row) { return row.get("_level") instanceof Number n ? n.intValue() : 0; }

    /** Numbers by size, dates in order, text naturally ("PO 2" before "PO 10"); blanks always last. */
    static int compare(Object a, Object b, boolean desc) {
        boolean na = a == null || a.toString().isBlank(), nb = b == null || b.toString().isBlank();
        if (na || nb) return na == nb ? 0 : na ? 1 : -1;
        int c;
        if (a instanceof Number x && b instanceof Number y) c = new BigDecimal(x.toString()).compareTo(new BigDecimal(y.toString()));
        else if (a instanceof LocalDate x && b instanceof LocalDate y) c = x.compareTo(y);
        else c = natural(a.toString(), b.toString());
        return desc ? -c : c;
    }

    /** Text with numbers in it compared number by number: "Line 2" &lt; "Line 10". */
    private static int natural(String a, String b) {
        int i = 0, j = 0;
        while (i < a.length() && j < b.length()) {
            char x = a.charAt(i), y = b.charAt(j);
            if (Character.isDigit(x) && Character.isDigit(y)) {
                int si = i, sj = j;
                while (i < a.length() && Character.isDigit(a.charAt(i))) i++;
                while (j < b.length() && Character.isDigit(b.charAt(j))) j++;
                int c = new BigDecimal(a.substring(si, i)).compareTo(new BigDecimal(b.substring(sj, j)));
                if (c != 0) return c;
            } else {
                int c = Character.compare(Character.toLowerCase(x), Character.toLowerCase(y));
                if (c != 0) return c;
                i++; j++;
            }
        }
        return Integer.compare(a.length() - i, b.length() - j);
    }
}
