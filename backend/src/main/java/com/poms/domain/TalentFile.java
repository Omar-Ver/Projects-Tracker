package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** A candidate's CV, or a file / e-mail attached to their technical interview or HR assessment. */
@Entity
@Table(name = "talent_files")
public class TalentFile {
    public enum Purpose { CV, TECH, HR }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "candidate_id", nullable = false)
    private Long candidateId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10)
    private Purpose purpose;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10)
    private EmployeeAttachment.Kind kind;
    @Column(nullable = false)
    private String fileName;
    @Column(nullable = false, length = 100)
    private String contentType;
    @Column(nullable = false)
    private long sizeBytes;
    @Column(length = 100)
    private String uploadedBy;
    @Column(nullable = false)
    private Instant uploadedAt = Instant.now();
    @Basic(fetch = FetchType.LAZY)
    @Column(nullable = false)
    private byte[] data;

    protected TalentFile() {}
    public TalentFile(Long candidateId, Purpose purpose, EmployeeAttachment.Kind kind, String fileName, String contentType, String by, byte[] data) {
        this.candidateId = candidateId; this.purpose = purpose; this.kind = kind; this.fileName = fileName; this.contentType = contentType;
        this.uploadedBy = by; this.data = data; this.sizeBytes = data.length;
    }
    public Long getId() { return id; }
    public Long getCandidateId() { return candidateId; }
    public Purpose getPurpose() { return purpose; }
    public EmployeeAttachment.Kind getKind() { return kind; }
    public String getFileName() { return fileName; }
    public String getContentType() { return contentType; }
    public long getSizeBytes() { return sizeBytes; }
    public String getUploadedBy() { return uploadedBy; }
    public Instant getUploadedAt() { return uploadedAt; }
    public byte[] getData() { return data; }
}
