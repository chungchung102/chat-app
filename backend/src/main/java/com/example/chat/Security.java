package com.example.chat;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.crypto.SecretKey;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.JwtClaimValidator;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
class Jwt {
    private final SecretKey key;
    /** Without JWT_SECRET a random key is used, so sessions end when the server restarts. */
    Jwt(@Value("${app.jwt-secret}") String secret) {
        var bytes = secret.getBytes(StandardCharsets.UTF_8);
        if (secret.isBlank()) new java.security.SecureRandom().nextBytes(bytes = new byte[32]);
        key = Keys.hmacShaKeyFor(bytes);
    }
    String create(String username) {
        return Jwts.builder().subject(username)
            .expiration(new Date(System.currentTimeMillis() + 86_400_000)).signWith(key).compact();
    }
    String username(String token) {
        return Jwts.parser().verifyWith(key).build().parseSignedClaims(token).getPayload().getSubject();
    }
}

record GoogleAccount(String id, String email) {}

/** Checks ID tokens from Google Sign-In: signature, expiry, issuer, audience and verified email. */
@Component
class Google {
    final String clientId;
    private final NimbusJwtDecoder decoder = NimbusJwtDecoder.withJwkSetUri("https://www.googleapis.com/oauth2/v3/certs").build();
    Google(@Value("${app.google-client-id}") String clientId) {
        this.clientId = clientId;
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(JwtValidators.createDefault(),
            new JwtClaimValidator<Object>("iss", i -> List.of("https://accounts.google.com", "accounts.google.com").contains(String.valueOf(i))),
            new JwtClaimValidator<List<String>>("aud", a -> a != null && a.contains(clientId))));
    }
    /** Throws if the token is not acceptable. */
    GoogleAccount verify(String token) {
        var claims = decoder.decode(token);
        String email = claims.getClaimAsString("email");
        if (claims.getSubject() == null || email == null || !Boolean.TRUE.equals(claims.getClaimAsBoolean("email_verified")))
            throw new IllegalArgumentException("unverified Google account");
        return new GoogleAccount(claims.getSubject(), email.toLowerCase());
    }
}

@Configuration
class Security {
    @Bean BCryptPasswordEncoder encoder() { return new BCryptPasswordEncoder(); }

    @Bean SecurityFilterChain chain(HttpSecurity http, Jwt jwt) throws Exception {
        var filter = new OncePerRequestFilter() {
            protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain next)
                    throws ServletException, IOException {
                String h = req.getHeader("Authorization");
                if (h != null && h.startsWith("Bearer ")) {
                    try {
                        var auth = new UsernamePasswordAuthenticationToken(jwt.username(h.substring(7)), null, List.of());
                        SecurityContextHolder.getContext().setAuthentication(auth);
                    } catch (Exception ignored) { }
                }
                next.doFilter(req, res);
            }
        };
        return http.csrf(c -> c.disable())
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .authorizeHttpRequests(a -> a.requestMatchers("/api/auth/**", "/ws", "/error").permitAll()
                .requestMatchers("/", "/index.html", "/assets/**", "/sw.js", "/favicon.ico", "/favicon.svg", "/icon-192.png").permitAll()
                .anyRequest().authenticated())
            .addFilterBefore(filter, UsernamePasswordAuthenticationFilter.class)
            .build();
    }
}
