package com.example.chat;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

/** Posts a mail request to the Google Apps Script in mail-script.gs. */
final class ScriptMail {
    // Apps Script answers a POST with a redirect to the result.
    private static final HttpClient HTTP = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL)
        .connectTimeout(Duration.ofSeconds(10)).build();

    static void post(String url, String json) {
        var request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(30))
            .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(json)).build();
        try {
            var response = HTTP.send(request, HttpResponse.BodyHandlers.ofString());
            // The script reports failures in the body, with status 200.
            if (response.statusCode() != 200 || !response.body().equals("ok"))
                throw new IllegalStateException("Mail script refused the request, status " + response.statusCode());
        } catch (IOException e) {
            throw new IllegalStateException("Mail script unreachable", e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }
}
