package com.poms.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

/**
 * Word files (.docx / .doc) turned into PDF by LibreOffice, so they can be viewed exactly as written. Only where
 * LibreOffice is installed (the local Docker image); elsewhere {@link #available()} is false and the screens use the
 * simpler HTML preview ({@link WordPreview}). Each file is converted in its own temporary folder (deleted afterwards)
 * with a throw-away LibreOffice profile; recent results are kept in memory.
 */
@Service
public class OfficePdfService {
    private static final Logger log = LoggerFactory.getLogger(OfficePdfService.class);
    private static final int CACHE = 40;

    private final String soffice;
    private final Semaphore running = new Semaphore(2);   // at most two conversions at a time
    private final Map<String, byte[]> cache = new LinkedHashMap<>(16, 0.75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<String, byte[]> e) { return size() > CACHE; }
    };

    public OfficePdfService(@Value("${poms.office-path:}") String configured) {
        String found = null;
        for (String p : new String[]{configured, "/usr/bin/soffice", "/usr/lib/libreoffice/program/soffice",
                "C:/Program Files/LibreOffice/program/soffice.exe"}) {
            if (p != null && !p.isBlank() && new File(p).canExecute()) { found = p; break; }
        }
        this.soffice = found;
        log.info(found == null ? "LibreOffice not found: Word files are previewed as simple HTML" : "Word files are shown as PDF using " + found);
    }

    public boolean available() { return soffice != null; }

    /** The Word file as PDF, or null if it can't be converted (no LibreOffice, too slow, broken file). */
    public byte[] toPdf(String cacheKey, String fileName, byte[] data) {
        if (soffice == null) return null;
        synchronized (cache) { byte[] hit = cache.get(cacheKey); if (hit != null) return hit; }
        String ext = fileName != null && fileName.toLowerCase(Locale.ROOT).endsWith(".doc") ? ".doc" : ".docx";
        Path dir = null;
        try {
            if (!running.tryAcquire(60, TimeUnit.SECONDS)) return null;
            try {
                dir = Files.createTempDirectory("poms-office-");
                Path in = dir.resolve("document" + ext);   // never the uploaded name: no paths or odd characters
                Files.write(in, data);
                Process p = new ProcessBuilder(soffice, "--headless", "--norestore", "--nolockcheck",
                        "-env:UserInstallation=" + dir.resolve("profile").toUri(),
                        "--convert-to", "pdf", "--outdir", dir.toString(), in.toString())
                        .redirectErrorStream(true).redirectOutput(dir.resolve("log.txt").toFile()).start();
                p.getOutputStream().close();
                if (!p.waitFor(60, TimeUnit.SECONDS)) { p.destroyForcibly(); log.warn("Word to PDF took too long: {}", fileName); return null; }
                Path pdf = dir.resolve("document.pdf");
                if (p.exitValue() != 0 || !Files.exists(pdf)) { log.warn("Word to PDF failed for {}", fileName); return null; }
                byte[] out = Files.readAllBytes(pdf);
                synchronized (cache) { cache.put(cacheKey, out); }
                return out;
            } finally {
                running.release();
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        } catch (Exception e) {
            log.warn("Word to PDF failed for {}: {}", fileName, e.getMessage());
            return null;
        } finally {
            if (dir != null) deleteQuietly(dir);
        }
    }

    private static void deleteQuietly(Path dir) {
        try (Stream<Path> s = Files.walk(dir)) {
            s.sorted(Comparator.reverseOrder()).forEach(x -> x.toFile().delete());
        } catch (Exception ignored) { /* temp folder: the OS cleans it up eventually */ }
    }
}
