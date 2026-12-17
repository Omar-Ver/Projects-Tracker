package com.poms.service;

import org.apache.poi.poifs.filesystem.DirectoryEntry;
import org.apache.poi.poifs.filesystem.DirectoryNode;
import org.apache.poi.poifs.filesystem.DocumentEntry;
import org.apache.poi.poifs.filesystem.Entry;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Reads a saved e-mail for viewing in the app: an .eml (MIME text) or an Outlook .msg (an OLE2 file, read with POI's
 * POIFS). Gives the headers, the HTML and/or plain-text body (pictures embedded with cid: put inline) and the e-mail's
 * own attachments. Nothing here runs or fetches anything: the HTML is shown in a sandboxed frame by the page.
 */
public final class EmailReader {
    private EmailReader() {}

    public record Part(String name, String contentType, byte[] data) {}

    public record Mail(String subject, String from, String to, String cc, String date, String html, String text, List<Part> attachments) {}

    public static Mail read(byte[] data, boolean outlookMsg) {
        return outlookMsg ? readMsg(data) : readEml(data);
    }

    // =================================================================== .eml

    private static final class Collect {
        String html, text;
        final List<Part> attachments = new ArrayList<>();
        final Map<String, Part> byCid = new HashMap<>();
    }

    static Mail readEml(byte[] data) {
        Entity top = entity(data);
        Collect c = new Collect();
        walk(top, c, 0);
        String html = c.html == null ? null : inlineCids(c.html, c.byCid);
        return new Mail(words(top.h("subject")), words(top.h("from")), words(top.h("to")), words(top.h("cc")), top.h("date"),
                html, c.text, c.attachments);
    }

    /** A MIME entity: its headers (unfolded, lower-case names, first one wins) and raw body bytes. */
    private record Entity(Map<String, String> headers, byte[] body) {
        String h(String name) { return headers.get(name); }
    }

    private static Entity entity(byte[] d) {
        int split = -1, skip = 0;
        for (int i = 0; i < d.length - 1; i++) {
            if (d[i] == '\n' && d[i + 1] == '\n') { split = i; skip = 2; break; }
            if (d[i] == '\r' && i + 3 < d.length && d[i + 1] == '\n' && d[i + 2] == '\r' && d[i + 3] == '\n') { split = i; skip = 4; break; }
        }
        String head = new String(d, 0, split < 0 ? d.length : split, StandardCharsets.ISO_8859_1);
        byte[] body = split < 0 ? new byte[0] : Arrays.copyOfRange(d, split + skip, d.length);
        Map<String, String> h = new LinkedHashMap<>();
        String name = null;
        StringBuilder value = new StringBuilder();
        for (String line : head.split("\r?\n")) {
            if (!line.isEmpty() && (line.charAt(0) == ' ' || line.charAt(0) == '\t') && name != null) { value.append(' ').append(line.trim()); continue; }
            if (name != null) h.putIfAbsent(name, value.toString().trim());
            int colon = line.indexOf(':');
            if (colon <= 0) { name = null; continue; }
            name = line.substring(0, colon).trim().toLowerCase(Locale.ROOT);
            value = new StringBuilder(line.substring(colon + 1));
        }
        if (name != null) h.putIfAbsent(name, value.toString().trim());
        return new Entity(h, body);
    }

    private static void walk(Entity e, Collect c, int depth) {
        if (depth > 12) return;
        String ct = Objects.requireNonNullElse(e.h("content-type"), "text/plain");
        String type = ct.split(";")[0].trim().toLowerCase(Locale.ROOT);
        String disposition = Objects.requireNonNullElse(e.h("content-disposition"), "").toLowerCase(Locale.ROOT);
        String fileName = param(e.h("content-disposition"), "filename");
        if (fileName == null) fileName = param(ct, "name");
        if (type.startsWith("multipart/")) {
            String boundary = param(ct, "boundary");
            if (boundary == null) return;
            for (byte[] part : splitParts(e.body(), boundary)) walk(entity(part), c, depth + 1);
            return;
        }
        byte[] content = decode(e.body(), e.h("content-transfer-encoding"));
        boolean attachment = disposition.startsWith("attachment") || (fileName != null && !type.startsWith("text/"));
        if (!attachment && type.equals("text/html") && c.html == null) { c.html = text(content, param(ct, "charset")); return; }
        if (!attachment && type.equals("text/plain") && c.text == null) { c.text = text(content, param(ct, "charset")); return; }
        String name = fileName != null ? words(fileName) : type.equals("message/rfc822") ? "attached message.eml" : "attachment-" + (c.attachments.size() + 1);
        Part p = new Part(name, type, content);
        String cid = e.h("content-id");
        if (cid != null) c.byCid.put(cid.replaceAll("[<>\\s]", ""), p);
        // pictures that only sit inside the body aren't listed again as attachments
        if (cid == null || disposition.startsWith("attachment")) c.attachments.add(p);
    }

    private static List<byte[]> splitParts(byte[] body, String boundary) {
        String s = new String(body, StandardCharsets.ISO_8859_1);
        String delim = "--" + boundary;
        List<byte[]> out = new ArrayList<>();
        int i = s.indexOf(delim);
        while (i >= 0) {
            int start = s.indexOf('\n', i);
            if (start < 0 || s.startsWith(delim + "--", i)) break;
            int next = s.indexOf("\n" + delim, start);
            int end = next < 0 ? s.length() : next;
            String part = s.substring(start + 1, end);
            if (part.endsWith("\r")) part = part.substring(0, part.length() - 1);
            out.add(part.getBytes(StandardCharsets.ISO_8859_1));
            i = next < 0 ? -1 : next + 1;
        }
        return out;
    }

    private static byte[] decode(byte[] body, String encoding) {
        String enc = encoding == null ? "" : encoding.trim().toLowerCase(Locale.ROOT);
        if (enc.equals("base64")) {
            String b = new String(body, StandardCharsets.ISO_8859_1).replaceAll("[^A-Za-z0-9+/=]", "");
            try { return Base64.getDecoder().decode(b); } catch (IllegalArgumentException ex) { return body; }
        }
        if (enc.equals("quoted-printable")) return quotedPrintable(new String(body, StandardCharsets.ISO_8859_1), false);
        return body;
    }

    private static byte[] quotedPrintable(String s, boolean underscoreIsSpace) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch == '=' && i + 1 < s.length() && (s.charAt(i + 1) == '\n' || s.charAt(i + 1) == '\r')) {   // soft line break
                i += s.charAt(i + 1) == '\r' && i + 2 < s.length() && s.charAt(i + 2) == '\n' ? 2 : 1;
            } else if (ch == '=' && i + 2 < s.length() && isHex(s.charAt(i + 1)) && isHex(s.charAt(i + 2))) {
                out.write(Integer.parseInt(s.substring(i + 1, i + 3), 16));
                i += 2;
            } else if (ch == '_' && underscoreIsSpace) out.write(' ');
            else out.write((byte) ch);
        }
        return out.toByteArray();
    }

    private static boolean isHex(char c) { return Character.digit(c, 16) >= 0; }

    private static String text(byte[] b, String charset) { return new String(b, charset(charset)); }

    private static Charset charset(String name) {
        try { return name == null ? StandardCharsets.UTF_8 : Charset.forName(name.trim()); } catch (Exception ex) { return StandardCharsets.UTF_8; }
    }

    private static final Pattern ENCODED_WORD = Pattern.compile("=\\?([^?]+)\\?([bBqQ])\\?([^?]*)\\?=");

    /** Header text with RFC 2047 encoded words (=?UTF-8?B?…?=) decoded. */
    static String words(String v) {
        if (v == null) return null;
        String s = utf8IfValid(v).replaceAll("\\?=\\s+=\\?", "?==?");   // whitespace between encoded words isn't shown
        Matcher m = ENCODED_WORD.matcher(s);
        StringBuilder out = new StringBuilder();
        while (m.find()) {
            byte[] raw = m.group(2).equalsIgnoreCase("B")
                    ? safeBase64(m.group(3))
                    : quotedPrintable(m.group(3), true);
            m.appendReplacement(out, Matcher.quoteReplacement(new String(raw, charset(m.group(1).split("\\*")[0]))));
        }
        m.appendTail(out);
        return out.toString().trim();
    }

    /** Headers are read byte-for-byte; many mail apps write them in plain UTF-8, so read them as UTF-8 when they are valid UTF-8. */
    private static String utf8IfValid(String latin1) {
        byte[] raw = latin1.getBytes(StandardCharsets.ISO_8859_1);
        try {
            return StandardCharsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                    .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT).decode(java.nio.ByteBuffer.wrap(raw)).toString();
        } catch (java.nio.charset.CharacterCodingException ex) {
            return latin1;
        }
    }

    private static byte[] safeBase64(String s) {
        try { return Base64.getDecoder().decode(s); } catch (IllegalArgumentException ex) { return s.getBytes(StandardCharsets.ISO_8859_1); }
    }

    /** A header parameter: name="value", name=value, or RFC 2231 name*=utf-8''value (and continuations name*0*=…). */
    static String param(String header, String name) {
        if (header == null) return null;
        Matcher star = Pattern.compile("(?i)(?:^|;)\\s*" + name + "\\*(?:0\\*?)?=\"?([^\";]*)\"?").matcher(header);
        if (star.find()) {
            StringBuilder all = new StringBuilder(star.group(1));
            for (int n = 1; n < 50; n++) {
                Matcher more = Pattern.compile("(?i)(?:^|;)\\s*" + name + "\\*" + n + "\\*?=\"?([^\";]*)\"?").matcher(header);
                if (!more.find()) break;
                all.append(more.group(1));
            }
            String v = all.toString();
            int q = v.indexOf("''");
            String cs = q > 0 ? v.substring(0, q) : "UTF-8";
            if (q >= 0) v = v.substring(q + 2);
            try { return java.net.URLDecoder.decode(v.replace("+", "%2B"), charset(cs)); } catch (Exception ex) { return v; }
        }
        Matcher m = Pattern.compile("(?i)(?:^|;)\\s*" + name + "=(\"([^\"]*)\"|[^;\\s]+)").matcher(header);
        if (!m.find()) return null;
        return m.group(2) != null ? m.group(2) : m.group(1);
    }

    private static String inlineCids(String html, Map<String, Part> byCid) {
        if (byCid.isEmpty()) return html;
        Matcher m = Pattern.compile("(?i)cid:([^\"'\\s)>]+)").matcher(html);
        StringBuilder out = new StringBuilder();
        while (m.find()) {
            Part p = byCid.get(m.group(1));
            String rep = p == null || !p.contentType().startsWith("image/") ? m.group()
                    : "data:" + p.contentType() + ";base64," + Base64.getEncoder().encodeToString(p.data());
            m.appendReplacement(out, Matcher.quoteReplacement(rep));
        }
        m.appendTail(out);
        return out.toString();
    }

    // =================================================================== .msg (Outlook)

    static Mail readMsg(byte[] data) {
        try (POIFSFileSystem fs = new POIFSFileSystem(new ByteArrayInputStream(data))) {
            DirectoryNode root = fs.getRoot();
            String subject = str(root, "0037");
            String fromName = str(root, "0C1A"), fromMail = firstNonNull(str(root, "5D01"), str(root, "0C1F"));
            String from = fromName == null ? fromMail : fromMail == null || fromMail.startsWith("/") || fromName.contains(fromMail) ? fromName : fromName + " <" + fromMail + ">";
            String headers = str(root, "007D");
            String date = null;
            if (headers != null) {
                Matcher m = Pattern.compile("(?im)^Date:\\s*(.+)$").matcher(headers);
                if (m.find()) date = m.group(1).trim();
            }
            String text = str(root, "1000");
            String html = null;
            byte[] htmlBytes = bin(root, "1013");
            if (htmlBytes != null) {
                String head = new String(htmlBytes, 0, Math.min(htmlBytes.length, 2048), StandardCharsets.ISO_8859_1);
                Matcher cs = Pattern.compile("(?i)charset=[\"']?([A-Za-z0-9_-]+)").matcher(head);
                html = new String(htmlBytes, charset(cs.find() ? cs.group(1) : "UTF-8"));
            } else html = str(root, "1013");
            // no HTML copy: Outlook may keep the HTML only inside the compressed RTF body
            if (html == null) {
                try { html = RtfHtml.html(RtfHtml.decompress(bin(root, "1009"))); } catch (RuntimeException ignored) { html = null; }
            }

            List<Part> attachments = new ArrayList<>();
            Map<String, Part> byCid = new HashMap<>();
            for (Entry en : root) {
                if (!(en instanceof DirectoryNode att) || !en.getName().startsWith("__attach_version1.0_")) continue;
                String name = firstNonNull(str(att, "3707"), str(att, "3704"), str(att, "3001"), "attachment-" + (attachments.size() + 1));
                String mime = firstNonNull(str(att, "370E"), "application/octet-stream");
                byte[] content = bin(att, "3701");
                if (content == null) { name = name + " (attached message)"; content = new byte[0]; }
                Part p = new Part(name, mime.toLowerCase(Locale.ROOT), content);
                String cid = str(att, "3712");
                if (cid != null) byCid.put(cid.replaceAll("[<>\\s]", ""), p);
                if (cid == null || html == null || !html.contains(cid)) attachments.add(p);
            }
            if (html != null) html = inlineCids(html, byCid);
            return new Mail(subject, from, str(root, "0E04"), str(root, "0E03"), date, html, text, attachments);
        } catch (IOException | RuntimeException ex) {
            throw new IllegalArgumentException("This Outlook message couldn't be read: " + ex.getMessage(), ex);
        }
    }

    /** A string property: Unicode (001F) or 8-bit (001E). */
    private static String str(DirectoryEntry dir, String tag) {
        byte[] u = bytes(dir, "__substg1.0_" + tag + "001F");
        if (u != null) return trimNul(new String(u, StandardCharsets.UTF_16LE));
        byte[] a = bytes(dir, "__substg1.0_" + tag + "001E");
        return a == null ? null : trimNul(new String(a, Charset.forName("windows-1252")));
    }

    private static byte[] bin(DirectoryEntry dir, String tag) { return bytes(dir, "__substg1.0_" + tag + "0102"); }

    private static byte[] bytes(DirectoryEntry dir, String name) {
        try {
            if (!dir.hasEntry(name)) return null;
            Entry e = dir.getEntry(name);
            if (!(e instanceof DocumentEntry)) return null;
            return ((DirectoryNode) dir).createDocumentInputStream(name).readAllBytes();
        } catch (IOException ex) {
            return null;
        }
    }

    private static String trimNul(String s) {
        int end = s.indexOf('\0');
        String t = (end >= 0 ? s.substring(0, end) : s).trim();
        return t.isEmpty() ? null : t;
    }

    @SafeVarargs
    private static <T> T firstNonNull(T... values) {
        for (T v : values) if (v != null) return v;
        return null;
    }
}
