package com.example.chat;

import com.fasterxml.jackson.databind.JsonNode;
import java.security.Principal;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

record Turn(String role, String text) {}
record Ask(List<Turn> history) {}

/** Assistant chat backed by Gemini. Nothing is stored; the browser sends the conversation each time. */
@RestController
@RequestMapping("/api/ai")
class Ai {
    private static final int PER_MINUTE = 10;
    private final String key, model; private final RestClient http;
    private final Map<String, long[]> usage = new ConcurrentHashMap<>();

    Ai(@Value("${app.gemini-key}") String key, @Value("${app.gemini-model}") String model) {
        this.key = key; this.model = model;
        var factory = new JdkClientHttpRequestFactory();
        factory.setReadTimeout(Duration.ofSeconds(60));
        http = RestClient.builder().baseUrl("https://generativelanguage.googleapis.com/v1beta").requestFactory(factory).build();
    }

    @PostMapping
    Map<String, String> ask(@RequestBody Ask in, Principal me) {
        if (key.isBlank()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        var history = in.history();
        if (history == null || history.isEmpty() || history.size() > 20 || history.stream().anyMatch(t -> t == null
                || t.text() == null || t.text().isBlank() || t.text().length() > 8000
                || !("user".equals(t.role()) || "model".equals(t.role()))))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        limit(me.getName());
        var contents = history.stream().map(t -> Map.of("role", t.role(), "parts", List.of(Map.of("text", t.text())))).toList();
        var body = Map.of(
            "systemInstruction", Map.of("parts", List.of(Map.of("text",
                "Bạn là trợ lý trong ứng dụng chat. Trả lời ngắn gọn, bằng ngôn ngữ của người dùng, không dùng Markdown."))),
            "contents", contents);
        try {
            var reply = http.post().uri("/models/{model}:generateContent", model).header("x-goog-api-key", key)
                .body(body).retrieve().body(JsonNode.class);
            var text = new StringBuilder();
            if (reply != null)
                for (var part : reply.path("candidates").path(0).path("content").path("parts"))
                    if (!part.path("thought").asBoolean()) text.append(part.path("text").asText());
            if (text.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_GATEWAY);
            return Map.of("text", text.toString());
        } catch (RestClientException e) {
            LoggerFactory.getLogger(Ai.class).warn("Gemini request failed: {}", e.getMessage());
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY);
        }
    }

    /** Keeps one user from using up the API quota. */
    private void limit(String user) {
        long minute = System.currentTimeMillis() / 60_000;
        var count = usage.compute(user, (u, v) -> v == null || v[0] != minute ? new long[] {minute, 1} : new long[] {minute, v[1] + 1});
        if (count[1] > PER_MINUTE) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
    }
}
