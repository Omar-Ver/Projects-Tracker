package com.poms.domain;

import jakarta.persistence.*;

/** The picture shown for a client (at most one per client). */
@Entity
@Table(name = "client_logos")
public class ClientLogo {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false)
    private Long clientId;
    @Column(nullable = false, length = 40)
    private String contentType;
    @Column(nullable = false)
    private byte[] data;

    protected ClientLogo() {}
    public ClientLogo(Long clientId, String contentType, byte[] data) { this.clientId = clientId; this.contentType = contentType; this.data = data; }

    public Long getId() { return id; }
    public String getContentType() { return contentType; }
    public byte[] getData() { return data; }
}
