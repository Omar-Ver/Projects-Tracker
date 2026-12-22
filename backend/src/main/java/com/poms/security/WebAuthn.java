package com.poms.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.math.BigInteger;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.X509EncodedKeySpec;
import java.util.Arrays;
import java.util.Base64;

/**
 * The checks of the WebAuthn standard (W3C, "Registering a new credential" and "Verifying an authentication assertion")
 * for a device's own fingerprint / face / PIN reader, without attestation. Every method throws {@link Invalid} when a
 * check fails. No library: none is available in the offline build, and only two signature types are accepted.
 */
public final class WebAuthn {
    private WebAuthn() {}

    public static final int ES256 = -7, RS256 = -257;
    private static final int PRESENT = 0x01, VERIFIED = 0x04, HAS_KEY = 0x40;
    private static final ObjectMapper JSON = new ObjectMapper();

    public static class Invalid extends RuntimeException {
        Invalid(String why) { super(why); }
    }

    /** Where the request reached us: the name in the address bar, and the Host header (null: not sent). */
    public record Site(String rpId, String host) {}
    public record NewKey(String credentialId, long signCount) {}

    public static String encode(byte[] b) { return Base64.getUrlEncoder().withoutPadding().encodeToString(b); }

    static byte[] decode(String s) {
        try { return Base64.getUrlDecoder().decode(s); } catch (RuntimeException e) { throw new Invalid("not base64url"); }
    }

    /** A new device: its key, checked against what the authenticator reported. */
    public static NewKey register(String clientData, String authenticatorData, String publicKey, int algorithm, String challenge, Site site) {
        checkClient(decode(clientData), "webauthn.create", challenge, site);
        byte[] auth = decode(authenticatorData);
        long count = checkAuthenticator(auth, site.rpId());
        if ((auth[32] & HAS_KEY) == 0 || auth.length < 55) throw new Invalid("no key in the authenticator data");
        int length = ByteBuffer.wrap(auth, 53, 2).getShort() & 0xFFFF;
        if (length == 0 || length > 1023 || auth.length < 55 + length) throw new Invalid("credential id");
        byte[] reported = Arrays.copyOfRange(auth, 55 + length, auth.length);
        // the browser's copy of the key must be the one inside the authenticator data
        PublicKey key = key(publicKey, algorithm);
        boolean same = key instanceof ECPublicKey ec
                ? contains(reported, fixed(ec.getW().getAffineX(), 32)) && contains(reported, fixed(ec.getW().getAffineY(), 32))
                : contains(reported, unsigned(((RSAPublicKey) key).getModulus()));
        if (!same) throw new Invalid("the key differs from the authenticator's");
        return new NewKey(encode(Arrays.copyOfRange(auth, 55, 55 + length)), count);
    }

    /** A sign-in: the challenge signed by the stored key after the person was verified. Returns the new signature count. */
    public static long verify(String clientData, String authenticatorData, String signature, String publicKey, int algorithm,
                              long lastCount, String challenge, Site site) {
        byte[] client = decode(clientData), auth = decode(authenticatorData);
        checkClient(client, "webauthn.get", challenge, site);
        long count = checkAuthenticator(auth, site.rpId());
        try {
            Signature s = Signature.getInstance(algorithm == ES256 ? "SHA256withECDSA" : "SHA256withRSA");
            s.initVerify(key(publicKey, algorithm));
            s.update(auth);
            s.update(sha256(client));
            if (!s.verify(decode(signature))) throw new Invalid("signature");
        } catch (java.security.GeneralSecurityException e) {
            throw new Invalid("signature");
        }
        // a count that doesn't grow means a copied key (devices that don't count always send 0)
        if ((count != 0 || lastCount != 0) && count <= lastCount) throw new Invalid("signature count");
        return count;
    }

    private static void checkClient(byte[] clientData, String type, String challenge, Site site) {
        JsonNode c;
        try { c = JSON.readTree(clientData); } catch (java.io.IOException e) { throw new Invalid("client data"); }
        if (c == null || !type.equals(c.path("type").asText())) throw new Invalid("type");
        if (challenge == null || !MessageDigest.isEqual(challenge.getBytes(StandardCharsets.US_ASCII), c.path("challenge").asText().getBytes(StandardCharsets.US_ASCII)))
            throw new Invalid("challenge");
        if (c.path("crossOrigin").asBoolean(false)) throw new Invalid("opened inside another site");
        URI origin;
        try { origin = URI.create(c.path("origin").asText()); } catch (IllegalArgumentException e) { throw new Invalid("origin"); }
        String host = origin.getHost();
        if (host == null || !host.equalsIgnoreCase(site.rpId())) throw new Invalid("origin");
        if (!"https".equals(origin.getScheme()) && !("http".equals(origin.getScheme()) && "localhost".equalsIgnoreCase(host))) throw new Invalid("origin is not secure");
        // the port too, unless the proxy in front left it out of the Host header
        if (site.host() != null && site.host().toLowerCase(java.util.Locale.ROOT).startsWith(site.rpId() + ":") && !site.host().equalsIgnoreCase(origin.getAuthority())) throw new Invalid("origin port");
    }

    private static long checkAuthenticator(byte[] auth, String rpId) {
        if (auth.length < 37) throw new Invalid("authenticator data");
        if (!MessageDigest.isEqual(Arrays.copyOf(auth, 32), sha256(rpId.getBytes(StandardCharsets.UTF_8)))) throw new Invalid("made for another site");
        if ((auth[32] & PRESENT) == 0 || (auth[32] & VERIFIED) == 0) throw new Invalid("the person was not verified");
        return ByteBuffer.wrap(auth, 33, 4).getInt() & 0xFFFFFFFFL;
    }

    private static PublicKey key(String spki, int algorithm) {
        if (algorithm != ES256 && algorithm != RS256) throw new Invalid("algorithm");
        try {
            PublicKey k = KeyFactory.getInstance(algorithm == ES256 ? "EC" : "RSA").generatePublic(new X509EncodedKeySpec(decode(spki)));
            if (k instanceof ECPublicKey ec && ec.getParams().getCurve().getField().getFieldSize() != 256) throw new Invalid("curve");
            if (k instanceof RSAPublicKey rsa && rsa.getModulus().bitLength() < 2048) throw new Invalid("key too short");
            return k;
        } catch (java.security.GeneralSecurityException e) {
            throw new Invalid("key");
        }
    }

    private static byte[] sha256(byte[] b) {
        try { return MessageDigest.getInstance("SHA-256").digest(b); } catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    private static byte[] unsigned(BigInteger n) {
        byte[] b = n.toByteArray();
        return b[0] == 0 ? Arrays.copyOfRange(b, 1, b.length) : b;
    }

    private static byte[] fixed(BigInteger n, int size) {
        byte[] b = unsigned(n), out = new byte[size];
        System.arraycopy(b, 0, out, size - b.length, b.length);
        return out;
    }

    private static boolean contains(byte[] all, byte[] part) {
        for (int i = 0; i + part.length <= all.length; i++)
            if (Arrays.equals(all, i, i + part.length, part, 0, part.length)) return true;
        return false;
    }
}
