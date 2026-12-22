package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.ProfileImage.Kind;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;

/**
 * Checks and re-encodes profile pictures. Every picture is decoded and drawn again, so only pixels are kept:
 * no camera, location or other embedded data, and nothing that is not really a JPEG or PNG gets through.
 * <ul>
 *   <li>Profile picture: square (as on Instagram and Facebook), at least 180 × 180, stored at up to 720 × 720.</li>
 *   <li>Cover: Facebook's 820 × 312 shape, at least 820 wide, stored at up to 1640 × 624.</li>
 *   <li>Photos: Instagram's shapes (square 1:1, portrait 4:5, landscape 1.91:1), at least 320 wide, stored at up to 1080 wide.</li>
 *   <li>Stickers: PNG with transparency, any shape from 1:3 to 3:1, at least 64 px, stored at up to 768 px;
 *       see-through edges are trimmed so the sticker hugs its subject.</li>
 * </ul>
 */
final class ProfileImages {
    private ProfileImages() {}

    static final long MAX_BYTES = 10L * 1024 * 1024;
    /** Larger pictures are refused before they are decoded (a small file can claim a huge size). */
    private static final int MAX_SIDE = 10_000;
    private static final long MAX_PIXELS = 50_000_000L;
    private static final Set<String> FORMATS = Set.of("jpeg", "jpg", "png");
    /** Instagram feed shapes: square, portrait, landscape. */
    static final double[] PHOTO_RATIOS = {1.0, 4.0 / 5.0, 1.91};
    static final double COVER_RATIO = 820.0 / 312.0;

    record Encoded(byte[] bytes, String contentType, int width, int height) {}

    static Encoded process(Kind kind, byte[] upload) {
        if (upload == null || upload.length == 0) throw ApiException.rule("Choose a picture to upload.");
        if (upload.length > MAX_BYTES) throw ApiException.rule("That picture is larger than 10 MB.");
        BufferedImage img = decode(upload);
        int w = img.getWidth(), h = img.getHeight();
        double ratio = (double) w / h;
        return switch (kind) {
            case AVATAR -> {
                if (Math.abs(ratio - 1) > 0.02) throw ApiException.rule("A profile picture must be square (1:1).");
                if (w < 180) throw ApiException.rule("A profile picture must be at least 180 × 180 pixels.");
                int side = Math.min(720, w);
                yield jpeg(scale(img, side, side, false));
            }
            case COVER -> {
                if (Math.abs(ratio / COVER_RATIO - 1) > 0.03) throw ApiException.rule("A cover picture must have Facebook's cover shape (820 × 312).");
                if (w < 820) throw ApiException.rule("A cover picture must be at least 820 × 312 pixels.");
                int cw = Math.min(1640, w);
                yield jpeg(scale(img, cw, (int) Math.round(cw / COVER_RATIO), false));
            }
            case PHOTO -> {
                double shape = 0;
                for (double r : PHOTO_RATIOS) if (Math.abs(ratio / r - 1) <= 0.02) shape = r;
                if (shape == 0) throw ApiException.rule("A photo must be square (1:1), portrait (4:5) or landscape (1.91:1), as on Instagram.");
                if (w < 320) throw ApiException.rule("A photo must be at least 320 pixels wide.");
                int pw = Math.min(1080, w);
                yield jpeg(scale(img, pw, (int) Math.round(pw / shape), false));
            }
            case STICKER -> {
                BufferedImage t = trim(img);
                if (t == null) throw ApiException.rule("That sticker is completely see-through.");
                int tw = t.getWidth(), th = t.getHeight();
                double tr = (double) tw / th;
                if (tr > 3 || tr < 1.0 / 3) throw ApiException.rule("A sticker can be at most three times as wide as it is tall, or the other way round.");
                if (Math.max(tw, th) < 64) throw ApiException.rule("A sticker must be at least 64 pixels across.");
                double f = Math.min(1, 768.0 / Math.max(tw, th));
                yield png(scale(t, Math.max(1, (int) Math.round(tw * f)), Math.max(1, (int) Math.round(th * f)), true));
            }
        };
    }

    static final long MAX_LOGO_BYTES = 5L * 1024 * 1024;

    /**
     * A client's logo, any shape: PNG and JPEG are drawn again at up to 256 px (see-through parts kept). A GIF is checked and
     * kept as it is, so an animated one keeps moving.
     */
    static Encoded logo(byte[] upload) {
        String accepted = "That file is not a PNG, JPEG or GIF picture.";
        if (upload == null || upload.length == 0) throw ApiException.rule("Choose a picture to upload.");
        if (upload.length > MAX_LOGO_BYTES) throw ApiException.rule("That logo is larger than 5 MB.");
        boolean gif = upload.length > 3 && upload[0] == 'G' && upload[1] == 'I' && upload[2] == 'F';
        BufferedImage img = decode(upload, gif ? Set.of("gif") : FORMATS, accepted);
        int w = img.getWidth(), h = img.getHeight();
        if (Math.max(w, h) < 32) throw ApiException.rule("A logo must be at least 32 pixels across.");
        if (gif) {
            if (Math.max(w, h) > 2000) throw ApiException.rule("A GIF logo can be at most 2,000 pixels on a side.");
            return new Encoded(upload, "image/gif", w, h);
        }
        double f = Math.min(1, 256.0 / Math.max(w, h));
        return png(scale(img, Math.max(1, (int) Math.round(w * f)), Math.max(1, (int) Math.round(h * f)), true));
    }

    private static BufferedImage decode(byte[] upload) { return decode(upload, FORMATS, "That file is not a JPEG or PNG picture."); }

    private static BufferedImage decode(byte[] upload, Set<String> formats, String otherwise) {
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(upload))) {
            Iterator<ImageReader> readers = in == null ? null : ImageIO.getImageReaders(in);
            if (readers == null || !readers.hasNext()) throw ApiException.rule(otherwise);
            ImageReader reader = readers.next();
            try {
                if (!formats.contains(reader.getFormatName().toLowerCase(Locale.ROOT))) throw ApiException.rule(otherwise);
                reader.setInput(in, true, true);
                int w = reader.getWidth(0), h = reader.getHeight(0);
                if (w > MAX_SIDE || h > MAX_SIDE || (long) w * h > MAX_PIXELS)
                    throw ApiException.rule("That picture is too large (at most 10,000 pixels on a side).");
                BufferedImage img = reader.read(0);
                if (img == null) throw ApiException.rule(otherwise);
                return img;
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            if (e instanceof ApiException a) throw a;
            throw ApiException.rule(otherwise);
        }
    }

    /** The smallest box around everything that is not fully see-through. */
    static BufferedImage trim(BufferedImage img) {
        if (!img.getColorModel().hasAlpha()) return img;
        int w = img.getWidth(), h = img.getHeight();
        int top = h, left = w, bottom = -1, right = -1;
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
                if ((img.getRGB(x, y) >>> 24) > 8) {
                    if (y < top) top = y;
                    if (y > bottom) bottom = y;
                    if (x < left) left = x;
                    if (x > right) right = x;
                }
        if (bottom < 0) return null;   // nothing visible
        return img.getSubimage(left, top, right - left + 1, bottom - top + 1);
    }

    /** Smooth downscaling: halves the picture step by step, then one bicubic pass to the exact size. */
    static BufferedImage scale(BufferedImage src, int w, int h, boolean alpha) {
        int type = alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB;
        BufferedImage cur = src;
        int cw = src.getWidth(), ch = src.getHeight();
        while (cw / 2 >= w && ch / 2 >= h) {
            cw /= 2; ch /= 2;
            cur = draw(cur, cw, ch, type, alpha);
        }
        return draw(cur, w, h, type, alpha);
    }

    private static BufferedImage draw(BufferedImage src, int w, int h, int type, boolean alpha) {
        BufferedImage out = new BufferedImage(w, h, type);
        Graphics2D g = out.createGraphics();
        try {
            if (!alpha) { g.setColor(Color.WHITE); g.fillRect(0, 0, w, h); }   // a see-through picture gets a white background
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.setRenderingHint(RenderingHints.KEY_ALPHA_INTERPOLATION, RenderingHints.VALUE_ALPHA_INTERPOLATION_QUALITY);
            g.drawImage(src, 0, 0, w, h, null);
        } finally {
            g.dispose();
        }
        return out;
    }

    private static Encoded jpeg(BufferedImage img) {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ImageOutputStream ios = ImageIO.createImageOutputStream(out)) {
            writer.setOutput(ios);
            ImageWriteParam p = writer.getDefaultWriteParam();
            p.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            p.setCompressionQuality(0.86f);
            writer.write(null, new IIOImage(img, null, null), p);
        } catch (IOException e) {
            throw new IllegalStateException("Could not encode the picture", e);
        } finally {
            writer.dispose();
        }
        return new Encoded(out.toByteArray(), "image/jpeg", img.getWidth(), img.getHeight());
    }

    private static Encoded png(BufferedImage img) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try {
            ImageIO.write(img, "png", out);
        } catch (IOException e) {
            throw new IllegalStateException("Could not encode the picture", e);
        }
        return new Encoded(out.toByteArray(), "image/png", img.getWidth(), img.getHeight());
    }
}
