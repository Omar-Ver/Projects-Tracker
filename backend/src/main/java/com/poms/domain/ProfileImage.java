package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** A picture on a user's own profile, as re-encoded by the server (no camera or location data). */
@Entity
@Table(name = "profile_images")
public class ProfileImage {

    /** AVATAR and COVER: one each; PHOTO and STICKER: a few, in the user's order. */
    public enum Kind { AVATAR, COVER, PHOTO, STICKER }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "user_id", nullable = false)
    private Long userId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10)
    private Kind kind;
    @Column(nullable = false, length = 20)
    private String contentType;
    @Column(nullable = false)
    private int width;
    @Column(nullable = false)
    private int height;
    /** Stickers: cut out around the subject (true) or the full picture. */
    @Column(nullable = false)
    private boolean cutOut;
    @Column(nullable = false)
    private int position;
    @Basic(fetch = FetchType.LAZY)
    @Column(nullable = false)
    private byte[] data;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    protected ProfileImage() {}

    public ProfileImage(Long userId, Kind kind, String contentType, int width, int height, boolean cutOut, int position, byte[] data) {
        this.userId = userId; this.kind = kind; this.contentType = contentType; this.width = width; this.height = height;
        this.cutOut = cutOut; this.position = position; this.data = data;
    }

    public Long getId() { return id; }
    public Long getUserId() { return userId; }
    public Kind getKind() { return kind; }
    public String getContentType() { return contentType; }
    public int getWidth() { return width; }
    public int getHeight() { return height; }
    public boolean isCutOut() { return cutOut; }
    public int getPosition() { return position; }
    public void setPosition(int position) { this.position = position; }
    public byte[] getData() { return data; }
    public Instant getCreatedAt() { return createdAt; }
}
