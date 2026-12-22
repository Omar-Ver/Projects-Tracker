package com.poms.domain;

import jakarta.persistence.*;

/** The picture of a employee (square JPEG), in its own table so lists never load it. */
@Entity
@Table(name = "employee_pictures")
public class EmployeePicture {
    @Id
    @Column(name = "employee_id")
    private Long id;
    @Column(nullable = false, length = 100)
    private String contentType;
    @Column(nullable = false)
    private byte[] data;

    protected EmployeePicture() {}
    public EmployeePicture(Long id, String contentType, byte[] data) { this.id = id; this.contentType = contentType; this.data = data; }
    public Long getId() { return id; }
    public String getContentType() { return contentType; }
    public byte[] getData() { return data; }
}
