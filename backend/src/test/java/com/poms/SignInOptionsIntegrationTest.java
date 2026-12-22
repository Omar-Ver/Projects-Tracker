package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.repository.PasskeyRepository;
import com.poms.service.UserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** Signing in with a username of one's own, and with a fingerprint (a software key stands in for the device). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-signin-options;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class SignInOptionsIntegrationTest {

    static final String PASSWORD = "qa-pass-123", SITE = "http://localhost";

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasskeyRepository passkeys;
    @Autowired UserService accounts;
    @Autowired com.poms.repository.AuditRepository audit;
    @Autowired PasswordEncoder encoder;
    MockMvc mvc;

    @BeforeEach
    void setUp() { mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build(); }

    private AppUser account(String name) {
        AppUser u = new AppUser(name, "QA", encoder.encode(PASSWORD), UserRole.PMO);
        u.setMustChangePassword(false);
        return users.save(u);
    }
    private record Answer(int status, JsonNode body, MockHttpSession session) {}
    private Answer send(MockHttpServletRequestBuilder req, Object body, MockHttpSession session) throws Exception {
        if (session != null) req.session(session);
        MvcResult r = mvc.perform(req.contentType(MediaType.APPLICATION_JSON).content(body == null ? "" : json.writeValueAsString(body))).andReturn();
        String s = r.getResponse().getContentAsString();
        return new Answer(r.getResponse().getStatus(), s.isEmpty() ? null : json.readTree(s), (MockHttpSession) r.getRequest().getSession(false));
    }
    private Answer login(String name, String password) throws Exception { return send(post("/api/auth/login"), Map.of("username", name, "password", password), null); }
    private Answer pick(MockHttpSession s, String name) throws Exception { return send(put("/api/me/username").with(csrf()), Map.of("loginName", name), s); }

    @Test
    void anOwnUsernameSignsInToTheSameAccount() throws Exception {
        account("own.name@example.test"); account("other@example.test"); account("plainname");
        MockHttpSession me = login("own.name@example.test", PASSWORD).session();
        MockHttpSession other = login("other@example.test", PASSWORD).session();

        assertThat(pick(me, "Omar.QA").body().get("loginName").asText()).isEqualTo("omar.qa");
        Answer in = login(" OMAR.qa ", PASSWORD);
        assertThat(in.status()).isEqualTo(200);
        assertThat(in.body().get("user").get("username").asText()).isEqualTo("own.name@example.test");
        assertThat(login("own.name@example.test", PASSWORD).status()).isEqualTo(200);

        assertThat(pick(other, "omar.QA").status()).isEqualTo(409);          // someone's username
        assertThat(pick(other, "plainname").status()).isEqualTo(409);        // someone's account name
        for (String bad : List.of("ab", "a@b.co", "has space", ".dot", "x".repeat(31))) assertThat(pick(other, bad).status()).as(bad).isEqualTo(422);
        assertThat(send(put("/api/me/username"), Map.of("loginName", "nocsrf"), other).status()).isEqualTo(403);

        assertThat(pick(me, "").body().get("loginName").isNull()).isTrue();
        assertThat(login("omar.qa", PASSWORD).status()).isEqualTo(401);
    }

    @Test
    void wrongPasswordsCountTogetherForBothNames() throws Exception {
        account("locky@example.test");
        pick(login("locky@example.test", PASSWORD).session(), "locky");
        for (int i = 0; i < 20 && login(i % 2 == 0 ? "locky" : "locky@example.test", "wrong-1").status() == 401; i++) { /* until locked */ }
        assertThat(login("locky", PASSWORD).status()).isNotEqualTo(200);
        assertThat(login("locky@example.test", PASSWORD).status()).isNotEqualTo(200);
    }

    @Test
    void theEmailOnTheAccountSignsInOnlyWhenNobodySharesIt() throws Exception {
        AppUser a = account("mail-a"), b = account("mail-b");
        a.setEmail("Mail.A@example.test"); users.save(a);
        assertThat(login("mail.a@example.test", PASSWORD).body().get("user").get("username").asText()).isEqualTo("mail-a");
        b.setEmail("mail.a@example.test"); users.save(b);
        assertThat(login("mail.a@example.test", PASSWORD).status()).isEqualTo(401);
    }

    // ------------------------------------------------------------------ fingerprint

    static String b64(byte[] b) { return Base64.getUrlEncoder().withoutPadding().encodeToString(b); }
    static byte[] sha(byte[] b) throws Exception { return MessageDigest.getInstance("SHA-256").digest(b); }
    static String client(String type, String challenge, String origin) {
        return b64(("{\"type\":\"" + type + "\",\"challenge\":\"" + challenge + "\",\"origin\":\"" + origin + "\",\"crossOrigin\":false}").getBytes(StandardCharsets.UTF_8));
    }

    /** What a laptop's fingerprint reader does. */
    static class Device {
        final KeyPair keys;
        final byte[] id = new byte[32];
        int count = 0;
        final boolean rsa;
        Device() throws Exception { this(false); }
        /** rsa: what Windows Hello often uses. */
        Device(boolean rsa) throws Exception {
            this.rsa = rsa;
            KeyPairGenerator g = KeyPairGenerator.getInstance(rsa ? "RSA" : "EC");
            if (rsa) g.initialize(2048); else g.initialize(new ECGenParameterSpec("secp256r1"));
            keys = g.generateKeyPair();
            new SecureRandom().nextBytes(id);
        }
        byte[] auth(int flags) throws Exception {
            return ByteBuffer.allocate(37).put(sha("localhost".getBytes())).put((byte) flags).putInt(count).array();
        }
        static byte[] pad(java.math.BigInteger n) {
            byte[] b = n.toByteArray(), out = new byte[32];
            for (int i = 0; i < Math.min(32, b.length); i++) out[31 - i] = b[b.length - 1 - i];
            return out;
        }
        Map<String, Object> register(String challenge) throws Exception {
            var out = new ByteArrayOutputStream();
            out.write(auth(0x45));
            out.write(new byte[16]); out.write(new byte[]{0, 32}); out.write(id);
            if (rsa) {
                byte[] n = ((java.security.interfaces.RSAPublicKey) keys.getPublic()).getModulus().toByteArray();   // 0, then 256 bytes
                out.write(new byte[]{(byte) 0xA4, 1, 3, 3, 0x39, 1, 0, 0x20, 0x59, 1, 0}); out.write(n, 1, 256);
                out.write(new byte[]{0x21, 0x43, 1, 0, 1});
                return Map.of("clientData", client("webauthn.create", challenge, SITE), "authenticatorData", b64(out.toByteArray()),
                        "publicKey", b64(keys.getPublic().getEncoded()), "algorithm", -257, "label", "Windows laptop");
            }
            ECPublicKey k = (ECPublicKey) keys.getPublic();
            out.write(new byte[]{(byte) 0xA5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32}); out.write(pad(k.getW().getAffineX()));
            out.write(new byte[]{0x22, 0x58, 32}); out.write(pad(k.getW().getAffineY()));
            return Map.of("clientData", client("webauthn.create", challenge, SITE), "authenticatorData", b64(out.toByteArray()),
                    "publicKey", b64(k.getEncoded()), "algorithm", -7, "label", "Test laptop");
        }
        Map<String, Object> sign(String challenge, String origin, int flags) throws Exception {
            count++;
            String client = client("webauthn.get", challenge, origin);
            byte[] auth = auth(flags);
            Signature s = Signature.getInstance(rsa ? "SHA256withRSA" : "SHA256withECDSA");
            s.initSign(keys.getPrivate()); s.update(auth); s.update(sha(Base64.getUrlDecoder().decode(client)));
            return new HashMap<>(Map.of("id", b64(id), "clientData", client, "authenticatorData", b64(auth), "signature", b64(s.sign())));
        }
    }

    private Device add(MockHttpSession me) throws Exception { return add(me, new Device()); }
    private Device add(MockHttpSession me, Device d) throws Exception {
        Answer o = send(post("/api/me/passkeys/options").with(csrf()), Map.of("password", PASSWORD), me);
        assertThat(o.status()).isEqualTo(200);
        assertThat(send(post("/api/me/passkeys").with(csrf()), d.register(o.body().get("challenge").asText()), me).status()).isEqualTo(201);
        return d;
    }
    private Answer touch(Device d, String origin, int flags) throws Exception {
        Answer o = send(post("/api/auth/login/passkey/options"), null, null);
        return send(post("/api/auth/login/passkey"), d.sign(o.body().get("challenge").asText(), origin, flags), o.session());
    }

    @Test
    void aFingerprintSignsInUntilTheDeviceIsRemoved() throws Exception {
        account("finger@example.test");
        MockHttpSession me = login("finger@example.test", PASSWORD).session();
        assertThat(send(post("/api/me/passkeys/options").with(csrf()), Map.of("password", "not-it-1"), me).status()).isEqualTo(422);
        Device d = add(me);

        Answer in = touch(d, SITE, 0x05);
        assertThat(in.status()).isEqualTo(200);
        assertThat(in.body().get("user").get("username").asText()).isEqualTo("finger@example.test");
        assertThat(send(get("/api/me/profile"), null, in.session()).status()).isEqualTo(200);

        JsonNode mine = send(get("/api/me/passkeys"), null, me).body();
        assertThat(mine).hasSize(1);
        assertThat(mine.get(0).get("lastUsedAt").isNull()).isFalse();
        long id = mine.get(0).get("id").asLong();
        account("stranger@example.test");
        MockHttpSession stranger = login("stranger@example.test", PASSWORD).session();
        assertThat(send(delete("/api/me/passkeys/" + id).with(csrf()), null, stranger).status()).isEqualTo(404);
        assertThat(send(delete("/api/me/passkeys/" + id).with(csrf()), null, me).status()).isEqualTo(204);
        assertThat(touch(d, SITE, 0x05).status()).isEqualTo(401);
    }

    @Test
    void theKeysWindowsHelloMakesWorkToo() throws Exception {
        account("windows@example.test");
        Device d = add(login("windows@example.test", PASSWORD).session(), new Device(true));
        assertThat(touch(d, SITE, 0x05).status()).isEqualTo(200);
        Answer o = send(post("/api/auth/login/passkey/options"), null, null);
        Map<String, Object> other = new Device(true).sign(o.body().get("challenge").asText(), SITE, 0x05);
        other.put("id", b64(d.id));
        assertThat(send(post("/api/auth/login/passkey"), other, o.session()).status()).isEqualTo(401);

        // a key that isn't the one the device reported is not stored
        MockHttpSession me = login("windows@example.test", PASSWORD).session();
        o = send(post("/api/me/passkeys/options").with(csrf()), Map.of("password", PASSWORD), me);
        Map<String, Object> swapped = new HashMap<>(new Device(true).register(o.body().get("challenge").asText()));
        swapped.put("publicKey", b64(new Device(true).keys.getPublic().getEncoded()));
        assertThat(send(post("/api/me/passkeys").with(csrf()), swapped, me).status()).isEqualTo(422);
    }

    @Test
    void theShortWaitForAFingerDoesNotShortenTheSession() throws Exception {
        account("session@example.test");
        MockHttpSession plain = login("session@example.test", PASSWORD).session();
        Device d = add(plain);
        MockHttpSession waiting = send(post("/api/auth/login/passkey/options"), null, null).session();
        assertThat(waiting.getMaxInactiveInterval()).isEqualTo(300);
        // gave up on the finger and typed the password
        MockHttpSession typed = send(post("/api/auth/login"), Map.of("username", "session@example.test", "password", PASSWORD), waiting).session();
        assertThat(typed.getMaxInactiveInterval()).isEqualTo(plain.getMaxInactiveInterval()).isNotEqualTo(300);
        assertThat(touch(d, SITE, 0x05).session().getMaxInactiveInterval()).isEqualTo(plain.getMaxInactiveInterval());
    }

    @Test
    void forgedOrRepeatedFingerprintAnswersAreRefused() throws Exception {
        AppUser u = account("forged@example.test");
        Device d = add(login("forged@example.test", PASSWORD).session());

        assertThat(touch(d, "https://evil.example", 0x05).status()).as("another site").isEqualTo(401);
        assertThat(audit.findAll()).anyMatch(a -> "SIGN_IN_FAILED".equals(a.getAction()) && "forged@example.test".equals(a.getEntityRef()) && "fingerprint refused".equals(a.getDetails()));
        assertThat(touch(d, SITE, 0x01).status()).as("finger not checked").isEqualTo(401);
        Answer o = send(post("/api/auth/login/passkey/options"), null, null);
        assertThat(send(post("/api/auth/login/passkey"), d.sign(b64(new byte[32]), SITE, 0x05), o.session()).status()).as("another challenge").isEqualTo(401);
        o = send(post("/api/auth/login/passkey/options"), null, null);
        Map<String, Object> other = new Device().sign(o.body().get("challenge").asText(), SITE, 0x05);
        other.put("id", b64(d.id));
        assertThat(send(post("/api/auth/login/passkey"), other, o.session()).status()).as("another key").isEqualTo(401);

        // the same answer twice
        o = send(post("/api/auth/login/passkey/options"), null, null);
        MockHttpSession s = o.session();
        Map<String, Object> once = d.sign(o.body().get("challenge").asText(), SITE, 0x05);
        Answer first = send(post("/api/auth/login/passkey"), once, s);
        assertThat(first.status()).isEqualTo(200);
        assertThat(send(post("/api/auth/login/passkey"), once, first.session()).status()).isEqualTo(422);
        // a copied key: its count doesn't grow
        d.count = 0;
        assertThat(touch(d, SITE, 0x05).status()).as("count went back").isEqualTo(401);
        d.count = 100;

        u = users.findById(u.getId()).orElseThrow();
        u.setEnabled(false); users.save(u);
        assertThat(touch(d, SITE, 0x05).status()).as("disabled account").isEqualTo(401);
        u = users.findById(u.getId()).orElseThrow();
        u.setEnabled(true); users.save(u);
        assertThat(touch(d, SITE, 0x05).status()).isEqualTo(200);
        accounts.resetPassword(u.getId());   // an administrator's reset takes the devices off too
        assertThat(passkeys.findByUserIdOrderByCreatedAtAsc(u.getId())).isEmpty();
        assertThat(touch(d, SITE, 0x05).status()).isEqualTo(401);
    }
}
