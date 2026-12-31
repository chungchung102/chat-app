package com.example.chat;

import java.math.BigInteger;
import java.net.URI;
import java.net.http.HttpRequest;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECGenParameterSpec;
import java.util.Base64;

/** Web Push requests signed with VAPID (RFC 8292). They carry no payload, so nothing needs encrypting. */
final class Vapid {
    private static final Base64.Encoder B64 = Base64.getUrlEncoder().withoutPadding();

    static KeyPair generate() throws GeneralSecurityException {
        var g = KeyPairGenerator.getInstance("EC");
        g.initialize(new ECGenParameterSpec("secp256r1"));
        return g.generateKeyPair();
    }

    /** The uncompressed point (65 bytes) that browsers expect. */
    static String publicKey(PublicKey key) {
        var w = ((ECPublicKey) key).getW();
        var out = new byte[65];
        out[0] = 4;
        copy(w.getAffineX(), out, 1);
        copy(w.getAffineY(), out, 33);
        return B64.encodeToString(out);
    }

    private static void copy(BigInteger n, byte[] out, int at) {
        var b = n.toByteArray();
        int length = Math.min(b.length, 32);
        System.arraycopy(b, b.length - length, out, at + 32 - length, length);
    }

    /** The server posts to this address, so only real browser push services are accepted. */
    static boolean allowed(String endpoint) {
        try {
            var u = URI.create(endpoint);
            var h = u.getHost();
            return endpoint.length() <= 1000 && "https".equals(u.getScheme()) && u.getPort() == -1 && u.getUserInfo() == null && h != null
                && (h.equals("fcm.googleapis.com") || h.equals("web.push.apple.com")
                    || h.endsWith(".push.services.mozilla.com") || h.endsWith(".notify.windows.com"));
        } catch (IllegalArgumentException | NullPointerException e) { return false; }
    }

    static HttpRequest request(URI endpoint, KeyPair keys, String subject, int ttl) throws GeneralSecurityException {
        var claims = "{\"aud\":\"" + endpoint.getScheme() + "://" + endpoint.getAuthority() + "\",\"exp\":"
            + (System.currentTimeMillis() / 1000 + 43200) + ",\"sub\":\"" + subject + "\"}";
        var body = encode("{\"typ\":\"JWT\",\"alg\":\"ES256\"}") + "." + encode(claims);
        var signer = Signature.getInstance("SHA256withECDSAinP1363Format");
        signer.initSign(keys.getPrivate());
        signer.update(body.getBytes(StandardCharsets.US_ASCII));
        return HttpRequest.newBuilder(endpoint)
            .header("Authorization", "vapid t=" + body + "." + B64.encodeToString(signer.sign()) + ", k=" + publicKey(keys.getPublic()))
            .header("TTL", String.valueOf(ttl)).header("Urgency", "high")
            .timeout(java.time.Duration.ofSeconds(10))
            .POST(HttpRequest.BodyPublishers.noBody()).build();
    }

    private static String encode(String s) { return B64.encodeToString(s.getBytes(StandardCharsets.UTF_8)); }
}
