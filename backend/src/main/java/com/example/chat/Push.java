package com.example.chat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpResponse;
import java.security.*;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.util.*;
import java.util.concurrent.CompletableFuture;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.mapping.Document;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Document("push_subscriptions")
record PushSubscription(@Id String endpoint, String username) {}

@Document("push_keys")
record PushKeys(@Id String id, byte[] publicKey, byte[] privateKey) {}

record Endpoint(String endpoint) {}

@RestController
@RequestMapping("/api/push")
class Push {
    private final MongoTemplate mongo; private final String subject; private final KeyPair keys;
    private final HttpClient http = HttpClient.newHttpClient();

    Push(MongoTemplate mt, @Value("${app.push-subject}") String subject) throws GeneralSecurityException {
        mongo = mt; this.subject = subject; keys = loadKeys();
    }

    /** Created on first start and kept, because existing subscriptions depend on it. */
    private KeyPair loadKeys() throws GeneralSecurityException {
        var saved = mongo.findById("vapid", PushKeys.class);
        if (saved == null) {
            var fresh = Vapid.generate();
            try { mongo.insert(new PushKeys("vapid", fresh.getPublic().getEncoded(), fresh.getPrivate().getEncoded())); }
            catch (DuplicateKeyException ignored) { }
            saved = mongo.findById("vapid", PushKeys.class);
        }
        var factory = KeyFactory.getInstance("EC");
        return new KeyPair(factory.generatePublic(new X509EncodedKeySpec(saved.publicKey())),
            factory.generatePrivate(new PKCS8EncodedKeySpec(saved.privateKey())));
    }

    @GetMapping("/key")
    Map<String, String> key() { return Map.of("key", Vapid.publicKey(keys.getPublic())); }

    @PostMapping("/subscribe")
    void subscribe(@RequestBody Endpoint in, java.security.Principal me) {
        if (!Vapid.allowed(in.endpoint())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        mongo.save(new PushSubscription(in.endpoint(), me.getName()));
    }

    /** Runs in the background, so a slow push service never delays the chat. */
    void send(Collection<String> targets, String sender, int ttl) {
        var names = targets.stream().filter(n -> !n.equals(sender)).toList();
        CompletableFuture.runAsync(() -> {
            for (var s : mongo.find(new Query(Criteria.where("username").in(names)), PushSubscription.class)) {
                try {
                    http.sendAsync(Vapid.request(URI.create(s.endpoint()), keys, subject, ttl), HttpResponse.BodyHandlers.discarding())
                        .thenAccept(r -> { if (r.statusCode() == 404 || r.statusCode() == 410) mongo.remove(s); });
                } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
            }
        }).exceptionally(e -> { LoggerFactory.getLogger(Push.class).warn("Could not send push", e); return null; });
    }
}
