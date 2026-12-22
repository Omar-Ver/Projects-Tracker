package com.poms.domain;

import jakarta.persistence.*;

/** The picture of a candidate (square JPEG), in its own table so lists never load it. */
@Entity
@Table(name = "talent_pictures")
public class TalentPicture {
    @Id
    @Column(name = "candidate_id")
    private Long id;
    @Column(nullable = false, length = 100)
    private String contentType;
    @Column(nullable = false)
    private byte[] data;

    protected TalentPicture() {}
    public TalentPicture(Long id, String contentType, byte[] data) { this.id = id; this.contentType = contentType; this.data = data; }
    public Long getId() { return id; }
    public String getContentType() { return contentType; }
    public byte[] getData() { return data; }
}
