package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** One device someone signs in from with their fingerprint. Holds the device's public key only. */
@Entity
@Table(name = "passkeys")
public class Passkey {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false)
    private Long userId;
    /** base64url, as the browser gives it. */
    @Column(nullable = false, unique = true, length = 1400)
    private String credentialId;
    /** The public key (X.509 / SPKI), base64url. */
    @Column(nullable = false, length = 2000)
    private String publicKey;
    /** COSE number: -7 = ES256, -257 = RS256. */
    @Column(nullable = false)
    private int algorithm;
    /** The site address it was made for: it only works there. */
    @Column(nullable = false)
    private String rpId;
    @Column(nullable = false)
    private long signCount;
    @Column(nullable = false, length = 80)
    private String label;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    private Instant lastUsedAt;

    protected Passkey() {}
    public Passkey(Long userId, String credentialId, String publicKey, int algorithm, String rpId, long signCount, String label) {
        this.userId = userId; this.credentialId = credentialId; this.publicKey = publicKey; this.algorithm = algorithm;
        this.rpId = rpId; this.signCount = signCount; this.label = label;
    }

    public void used(long signCount) { this.signCount = signCount; this.lastUsedAt = Instant.now(); }

    public Long getId() { return id; }
    public Long getUserId() { return userId; }
    public String getCredentialId() { return credentialId; }
    public String getPublicKey() { return publicKey; }
    public int getAlgorithm() { return algorithm; }
    public String getRpId() { return rpId; }
    public long getSignCount() { return signCount; }
    public String getLabel() { return label; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getLastUsedAt() { return lastUsedAt; }
}
