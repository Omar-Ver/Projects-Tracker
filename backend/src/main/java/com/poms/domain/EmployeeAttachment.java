package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** A file kept on a person's profile: an e-mail (.eml / .msg), a PDF or a picture. */
@Entity
@Table(name = "employee_attachments")
public class EmployeeAttachment {
    public enum Kind { EMAIL, PDF, IMAGE, WORD }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "employee_id")
    private Employee employee;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10)
    private Kind kind;
    @Column(name = "file_name", nullable = false, length = 255)
    private String fileName;
    @Column(name = "content_type", nullable = false, length = 100)
    private String contentType;
    @Column(name = "size_bytes", nullable = false)
    private long sizeBytes;
    @Column(length = 500)
    private String note;
    @Column(name = "uploaded_by", length = 100)
    private String uploadedBy;
    @Column(name = "uploaded_at", nullable = false)
    private Instant uploadedAt = Instant.now();
    /** A personal document (ID, passport...): only people with the "Personal documents" permission see it. */
    @Column(nullable = false)
    private boolean personal;
    /** For a personal document: what it is (National ID, Passport, ...). */
    @Column(name = "doc_type", length = 40)
    private String docType;

    /** The caliber CV: at most one per person. */
    @Column(name = "is_cv", nullable = false)
    private boolean cv;
    @Basic(fetch = FetchType.LAZY)
    @Column(nullable = false)
    private byte[] data;

    protected EmployeeAttachment() {}
    public EmployeeAttachment(Employee employee, Kind kind, String fileName, String contentType, String note, String uploadedBy, byte[] data) {
        this.employee = employee; this.kind = kind; this.fileName = fileName; this.contentType = contentType;
        this.note = note; this.uploadedBy = uploadedBy; this.data = data; this.sizeBytes = data.length;
    }

    public Long getId() { return id; }
    public Employee getEmployee() { return employee; }
    public Kind getKind() { return kind; }
    public String getFileName() { return fileName; }
    public String getContentType() { return contentType; }
    public long getSizeBytes() { return sizeBytes; }
    public String getNote() { return note; }
    public void setNote(String note) { this.note = note; }
    public String getUploadedBy() { return uploadedBy; }
    public Instant getUploadedAt() { return uploadedAt; }
    public byte[] getData() { return data; }
    public boolean isCv() { return cv; }
    public boolean isPersonal() { return personal; }
    public void setPersonal(boolean personal) { this.personal = personal; }
    public String getDocType() { return docType; }
    public void setDocType(String docType) { this.docType = docType; }
    public void setCv(boolean cv) { this.cv = cv; }
}
