package com.example.chat;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.mapping.Document;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.http.HttpStatus;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Document("password_resets")
record ResetCode(@Id String email, String codeHash, Instant expires, int attempts) {}

record Forgot(String email) {}
record Reset(String email, String code, String password) {}

@RestController
@RequestMapping("/api/auth")
class PasswordReset {
    private static final Duration LIFETIME = Duration.ofMinutes(10), COOLDOWN = Duration.ofMinutes(1);
    private final Users users; private final MongoTemplate mongo; private final BCryptPasswordEncoder encoder;
    private final JavaMailSender mail; private final String from; private final boolean configured;
    private final SecureRandom random = new SecureRandom();
    private final String scriptUrl, scriptSecret;
    private final com.fasterxml.jackson.databind.ObjectMapper json;

    PasswordReset(Users u, MongoTemplate mt, BCryptPasswordEncoder e, JavaMailSender m,
            @Value("${spring.mail.username}") String from, @Value("${spring.mail.password}") String secret,
            @Value("${app.mail-script-url}") String url, @Value("${app.mail-script-secret}") String key,
            com.fasterxml.jackson.databind.ObjectMapper mapper) {
        scriptUrl = url; scriptSecret = key; json = mapper;
        users = u; mongo = mt; encoder = e; mail = m; this.from = from;
        configured = !url.isBlank() && !key.isBlank() || !from.isBlank() && !secret.isBlank();
    }

    /** Answers the same way whether or not the email has an account. */
    @PostMapping("/forgot")
    void forgot(@RequestBody Forgot in) {
        if (!configured) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        var email = normalize(in.email());
        CompletableFuture.runAsync(() -> send(email))
            .exceptionally(e -> { LoggerFactory.getLogger(PasswordReset.class).warn("Could not send reset code", e); return null; });
    }

    private void send(String email) {
        if (!users.existsByEmail(email)) return;
        var code = String.format("%08d", random.nextInt(100_000_000));
        var expires = Instant.now().plus(LIFETIME);
        try {
            // Matches only a code older than the cooldown; a newer one makes the upsert collide on the id.
            mongo.upsert(new Query(Criteria.where("_id").is(email).and("expires").lt(expires.minus(COOLDOWN))),
                new Update().set("codeHash", encoder.encode(code)).set("expires", expires).set("attempts", 0), ResetCode.class);
        } catch (DuplicateKeyException e) { return; }
        deliver(email, "Mã đặt lại mật khẩu",
            "Mã của bạn: " + code + "\nMã có hiệu lực trong 10 phút. Nếu bạn không yêu cầu, hãy bỏ qua thư này.");
    }

    /** Some hosts block SMTP, so a Google Apps Script sends the mail over HTTPS when one is set. */
    private void deliver(String to, String subject, String text) {
        if (!scriptUrl.isBlank() && !scriptSecret.isBlank()) {
            try {
                ScriptMail.post(scriptUrl, json.writeValueAsString(Map.of("secret", scriptSecret, "to", to, "subject", subject, "text", text)));
            } catch (com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException(e); }
            return;
        }
        var message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(to);
        message.setSubject(subject);
        message.setText(text);
        mail.send(message);
    }

    @PostMapping("/reset")
    void reset(@RequestBody Reset in) {
        if (in.code() == null || in.password() == null || in.password().length() < 6 || in.password().length() > 64)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var email = normalize(in.email());
        // Counting the attempt before checking the code stops parallel guessing.
        var saved = mongo.findAndModify(new Query(Criteria.where("_id").is(email).and("expires").gt(Instant.now()).and("attempts").lt(5)),
            new Update().inc("attempts", 1), ResetCode.class);
        if (saved == null || !encoder.matches(in.code().strip(), saved.codeHash())
                || mongo.remove(new Query(Criteria.where("_id").is(email).and("codeHash").is(saved.codeHash())), ResetCode.class).getDeletedCount() != 1)
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        var user = users.findByEmail(email).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        users.save(new User(user.username(), encoder.encode(in.password()), user.email(), user.googleId()));
    }

    private static String normalize(String email) {
        if (email == null || email.isBlank() || email.length() > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return email.strip().toLowerCase();
    }
}
