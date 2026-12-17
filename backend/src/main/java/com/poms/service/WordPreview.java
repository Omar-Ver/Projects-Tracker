package com.poms.service;

import com.poms.common.ApiException;
import org.apache.poi.xwpf.usermodel.*;

import java.io.ByteArrayInputStream;
import java.util.Base64;
import java.util.List;
import java.util.Locale;

/**
 * A Word (.docx) file as simple HTML for viewing in the app: headings, paragraphs (bold / italic / underline),
 * bullet and numbered lists, tables and pictures. Not a faithful layout: enough to read a CV without downloading it.
 * Old .doc files can't be read (download them).
 */
public final class WordPreview {
    private WordPreview() {}

    public static String html(String fileName, byte[] data) {
        String lower = fileName == null ? "" : fileName.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".doc"))
            throw ApiException.rule("Old Word (.doc) files can't be shown here: download it to open it in Word, or save it as .docx.");
        try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(data))) {
            StringBuilder out = new StringBuilder("<div class=\"doc\">");
            body(doc.getBodyElements(), out);
            return out.append("</div>").toString();
        } catch (ApiException e) {
            throw e;
        } catch (Exception e) {
            throw ApiException.rule("This Word file can't be shown here: download it to open it in Word.");
        }
    }

    private static void body(List<IBodyElement> elements, StringBuilder out) {
        String openList = null;   // "ul" / "ol" while consecutive list paragraphs are written
        for (IBodyElement el : elements) {
            if (el instanceof XWPFParagraph p) {
                String list = p.getNumID() == null ? null : isNumbered(p) ? "ol" : "ul";
                if (openList != null && !openList.equals(list)) { out.append("</").append(openList).append('>'); openList = null; }
                if (list != null && openList == null) { out.append('<').append(list).append('>'); openList = list; }
                paragraph(p, list != null, out);
            } else {
                if (openList != null) { out.append("</").append(openList).append('>'); openList = null; }
                if (el instanceof XWPFTable t) table(t, out);
            }
        }
        if (openList != null) out.append("</").append(openList).append('>');
    }

    private static boolean isNumbered(XWPFParagraph p) {
        String f = p.getNumFmt();
        return f != null && !f.equalsIgnoreCase("bullet");
    }

    private static void paragraph(XWPFParagraph p, boolean item, StringBuilder out) {
        String style = p.getStyle() == null ? "" : p.getStyle().toLowerCase(Locale.ROOT);
        String tag = item ? "li" : style.startsWith("title") ? "h1" : style.matches("heading ?1|heading1") ? "h2"
                : style.startsWith("heading") ? "h3" : "p";
        StringBuilder inner = new StringBuilder();
        for (IRunElement r : p.getIRuns()) if (r instanceof XWPFRun run) run(run, inner);
        if (inner.isEmpty() && !item) { out.append("<p class=\"gap\"></p>"); return; }
        String align = switch (p.getAlignment()) {
            case CENTER -> " style=\"text-align:center\"";
            case RIGHT, END -> " style=\"text-align:right\"";
            default -> "";
        };
        out.append('<').append(tag).append(align).append('>').append(inner).append("</").append(tag).append('>');
    }

    private static void run(XWPFRun run, StringBuilder out) {
        for (XWPFPicture pic : run.getEmbeddedPictures()) {
            XWPFPictureData d = pic.getPictureData();
            if (d == null || d.getData() == null || d.getData().length > 5_000_000) continue;
            String mime = switch (d.getPictureType()) {
                case 6 -> "image/png";       // Document.PICTURE_TYPE_PNG
                case 5 -> "image/jpeg";      // JPEG
                case 8 -> "image/gif";       // GIF
                default -> null;
            };
            if (mime != null) out.append("<img alt=\"\" src=\"data:").append(mime).append(";base64,")
                    .append(Base64.getEncoder().encodeToString(d.getData())).append("\">");
        }
        String text = run.text();
        if (text == null || text.isEmpty()) return;
        String t = escape(text).replace("\t", "&emsp;").replace("\n", "<br>");
        if (run.isBold()) t = "<b>" + t + "</b>";
        if (run.isItalic()) t = "<i>" + t + "</i>";
        if (run.getUnderline() != null && run.getUnderline() != UnderlinePatterns.NONE) t = "<u>" + t + "</u>";
        out.append(t);
    }

    private static void table(XWPFTable t, StringBuilder out) {
        out.append("<table>");
        for (XWPFTableRow row : t.getRows()) {
            out.append("<tr>");
            for (XWPFTableCell cell : row.getTableCells()) {
                out.append("<td>");
                body(cell.getBodyElements(), out);
                out.append("</td>");
            }
            out.append("</tr>");
        }
        out.append("</table>");
    }

    private static String escape(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }
}
