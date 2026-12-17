package com.poms.service;

import java.io.ByteArrayOutputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Deque;

/**
 * Outlook often keeps an HTML e-mail's body only as compressed RTF (PR_RTF_COMPRESSED) with the HTML wrapped inside it.
 * This undoes both: the "LZFu" compression ([MS-OXRTFCP]) and the HTML-in-RTF wrapping ([MS-OXRTFEX]), giving back the
 * e-mail's original HTML, with its tables, bold text and pictures.
 */
final class RtfHtml {
    private RtfHtml() {}

    private static final String PREBUF = "{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx";

    /** The RTF inside a PR_RTF_COMPRESSED value, or null if it isn't one. */
    static byte[] decompress(byte[] in) {
        if (in == null || in.length < 16) return null;
        int compSize = le(in, 0), rawSize = le(in, 4), type = le(in, 8);
        if (type == 0x414C454D) {                       // "MELA": stored as is
            int n = Math.min(rawSize, in.length - 16);
            byte[] out = new byte[Math.max(n, 0)];
            System.arraycopy(in, 16, out, 0, out.length);
            return out;
        }
        if (type != 0x75465A4C) return null;            // "LZFu"
        byte[] dict = new byte[4096];
        byte[] pre = PREBUF.getBytes(StandardCharsets.ISO_8859_1);
        System.arraycopy(pre, 0, dict, 0, pre.length);
        int write = pre.length;
        ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(rawSize, 16));
        int pos = 16, end = Math.min(in.length, compSize + 4);
        outer:
        while (pos < end) {
            int control = in[pos++] & 0xFF;
            for (int bit = 0; bit < 8; bit++) {
                if (pos >= end) break outer;
                if ((control & (1 << bit)) == 0) {
                    byte b = in[pos++];
                    out.write(b);
                    dict[write++ & 0xFFF] = b;
                } else {
                    if (pos + 1 >= end) break outer;
                    int word = ((in[pos] & 0xFF) << 8) | (in[pos + 1] & 0xFF);
                    pos += 2;
                    int offset = word >> 4, length = (word & 0xF) + 2;
                    if (offset == (write & 0xFFF)) break outer;   // the end marker
                    for (int i = 0; i < length; i++) {
                        byte b = dict[(offset + i) & 0xFFF];
                        out.write(b);
                        dict[write++ & 0xFFF] = b;
                    }
                }
            }
        }
        return out.toByteArray();
    }

    private static int le(byte[] b, int at) {
        return (b[at] & 0xFF) | (b[at + 1] & 0xFF) << 8 | (b[at + 2] & 0xFF) << 16 | (b[at + 3] & 0xFF) << 24;
    }

    /** The original HTML of an RTF body that wraps HTML (\fromhtml1), or null for ordinary RTF. */
    static String html(byte[] rtfBytes) {
        if (rtfBytes == null) return null;
        String rtf = new String(rtfBytes, StandardCharsets.ISO_8859_1);
        if (!rtf.substring(0, Math.min(rtf.length(), 512)).contains("\\fromhtml")) return null;
        return new Unwrap(rtf).run();
    }

    private static final class Unwrap {
        final String s;
        int i;
        Charset cs = Charset.forName("windows-1252");
        final StringBuilder out = new StringBuilder();
        final ByteArrayOutputStream bytes = new ByteArrayOutputStream();   // 8-bit text waiting to be decoded
        /** per group: [skip destination, inside an \htmltag group, \htmlrtf (RTF-only text) on, \\uc count] */
        record State(boolean skip, boolean tag, boolean rtfOnly, int uc) {}
        final Deque<State> stack = new ArrayDeque<>();
        State st = new State(false, false, false, 1);

        Unwrap(String s) { this.s = s; }

        boolean emitting() { return !st.skip && (st.tag || !st.rtfOnly); }

        void flush() {
            if (bytes.size() > 0) { out.append(new String(bytes.toByteArray(), cs)); bytes.reset(); }
        }
        void text(char c) { if (emitting()) bytes.write(c); }
        void str(String t) { if (emitting()) { flush(); out.append(t); } }

        String run() {
            int n = s.length();
            while (i < n) {
                char c = s.charAt(i);
                if (c == '{') {
                    stack.push(st);
                    i++;
                    // {\*\htmltag...}: HTML kept from the original; any other {\*\...} destination is RTF only
                    if (s.startsWith("\\*", i)) {
                        int j = i + 2;
                        while (j < n && (s.charAt(j) == ' ' || s.charAt(j) == '\r' || s.charAt(j) == '\n')) j++;
                        if (s.startsWith("\\htmltag", j)) { st = new State(st.skip, true, st.rtfOnly, st.uc); i = j + 8; skipParam(); }
                        else st = new State(true, st.tag, st.rtfOnly, st.uc);
                    }
                } else if (c == '}') {
                    st = stack.isEmpty() ? st : stack.pop();
                    i++;
                } else if (c == '\\') {
                    control();
                } else if (c == '\r' || c == '\n') {
                    i++;
                } else {
                    text(c);
                    i++;
                }
            }
            flush();
            return out.toString();
        }

        /** The number after a control word (and the one space that may end it). */
        Integer skipParam() {
            int n = s.length(), start = i;
            if (i < n && s.charAt(i) == '-') i++;
            while (i < n && Character.isDigit(s.charAt(i))) i++;
            Integer value = i > start && !(i == start + 1 && s.charAt(start) == '-') ? Integer.valueOf(s.substring(start, i)) : null;
            if (i < n && s.charAt(i) == ' ') i++;
            return value;
        }

        void control() {
            int n = s.length();
            i++;                                     // the backslash
            if (i >= n) return;
            char c = s.charAt(i);
            if (c == '\\' || c == '{' || c == '}') { text(c); i++; return; }
            if (c == '\'') {                         // \'hh: one byte in the document's code page
                if (i + 2 < n + 0 && i + 3 <= n) {
                    try { int b = Integer.parseInt(s.substring(i + 1, i + 3), 16); if (emitting()) bytes.write(b); } catch (NumberFormatException ignored) { }
                }
                i += 3;
                return;
            }
            if (c == '~') { str(" "); i++; return; }
            if (c == '_') { str("-"); i++; return; }
            if (c == '\r' || c == '\n') { str("\r\n"); i++; return; }
            if (!Character.isLetter(c)) { i++; return; }
            int start = i;
            while (i < n && Character.isLetter(s.charAt(i))) i++;
            String word = s.substring(start, i);
            Integer p = skipParam();
            switch (word) {
                case "htmlrtf" -> st = new State(st.skip, st.tag, p == null || p != 0, st.uc);
                case "ansicpg" -> { if (p != null) try { flush(); cs = Charset.forName("windows-" + p); } catch (Exception ignored) { } }
                case "uc" -> st = new State(st.skip, st.tag, st.rtfOnly, p == null ? 1 : p);
                case "u" -> {
                    if (p != null) str(String.valueOf((char) (p < 0 ? p + 65536 : p)));
                    skipFallback(st.uc);
                }
                case "par", "line" -> str("\r\n");
                case "tab" -> str("\t");
                case "lquote" -> str("‘");
                case "rquote" -> str("’");
                case "ldblquote" -> str("“");
                case "rdblquote" -> str("”");
                case "bullet" -> str("•");
                case "endash" -> str("–");
                case "emdash" -> str("—");
                case "fonttbl", "colortbl", "stylesheet", "info", "pict", "listtable", "listoverridetable" ->
                        st = new State(true, st.tag, st.rtfOnly, st.uc);
                default -> { }
            }
        }

        /** After \\uN, the stand-in characters for readers that don't know Unicode. */
        void skipFallback(int count) {
            int n = s.length();
            for (int k = 0; k < count && i < n; k++) {
                char c = s.charAt(i);
                if (c == '\\' && i + 1 < n && s.charAt(i + 1) == '\'') i += 4;
                else if (c == '{' || c == '}' || c == '\\') break;
                else i++;
            }
        }
    }
}
