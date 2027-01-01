package com.example.chat;

import java.security.Principal;
import java.time.Instant;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.*;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.config.*;
import org.springframework.messaging.simp.stomp.*;
import org.springframework.messaging.support.*;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.stereotype.Controller;
import org.springframework.web.socket.config.annotation.*;

@Configuration
@EnableWebSocketMessageBroker
class Socket implements WebSocketMessageBrokerConfigurer {
    private final Jwt jwt;
    private final String origin;
    Socket(Jwt jwt, @org.springframework.beans.factory.annotation.Value("${app.origin}") String origin) { this.jwt = jwt; this.origin = origin; }

    public void registerStompEndpoints(StompEndpointRegistry r) {
        r.addEndpoint("/ws").setAllowedOrigins(origin);
    }
    public void configureMessageBroker(MessageBrokerRegistry r) {
        r.enableSimpleBroker("/queue");
        r.setApplicationDestinationPrefixes("/app");
    }
    public void configureClientInboundChannel(ChannelRegistration reg) {
        reg.interceptors(new ChannelInterceptor() {
            public org.springframework.messaging.Message<?> preSend(org.springframework.messaging.Message<?> m, MessageChannel ch) {
                var a = MessageHeaderAccessor.getAccessor(m, StompHeaderAccessor.class);
                var cmd = a.getCommand();
                String dest = a.getDestination();
                if (cmd == StompCommand.CONNECT) {
                    String token = a.getFirstNativeHeader("token");
                    a.setUser(new UsernamePasswordAuthenticationToken(jwt.username(token), null, java.util.List.of()));
                } else if (cmd == StompCommand.SUBSCRIBE && !"/user/queue/messages".equals(dest) && !"/user/queue/typing".equals(dest) && !"/user/queue/call".equals(dest)
                        || cmd == StompCommand.SEND && !"/app/chat".equals(dest) && !"/app/typing".equals(dest) && !"/app/call".equals(dest)) {
                    throw new IllegalArgumentException("Destination not allowed");
                }
                return m;
            }
        });
    }
}

record Outgoing(String recipient, String content, String replyTo) {}
record Typing(String from, String recipient) {}
record Signal(String from, String to, String type, String callId, String sdp) {}

@Controller
class ChatController {
    private final Messages messages; private final Friendships friendships; private final Groups groups; private final SimpMessagingTemplate out;
    private final Push push;
    ChatController(Messages m, Friendships f, Groups g, SimpMessagingTemplate o, Push p) { push = p; messages = m; friendships = f; groups = g; out = o; }

    @MessageMapping("/chat")
    void send(Outgoing in, Principal me) {
        if (in.content() == null || in.content().isBlank() || in.content().length() > 2000 || in.recipient() == null) return;
        var targets = targets(in.recipient(), me.getName());
        if (targets == null) return;
        if (in.replyTo() != null && messages.findById(in.replyTo())
                .filter(q -> sameChat(q, me.getName(), in.recipient())).isEmpty()) return;
        var saved = messages.save(new Message(null, me.getName(), in.recipient(), in.content().strip(), Instant.now(), null, in.replyTo(), false, null));
        for (var name : targets) out.convertAndSendToUser(name, "/queue/messages", saved);
        push.send(targets, me.getName(), 86400);
    }

    @MessageMapping("/typing")
    void typing(Outgoing in, Principal me) {
        if (in.recipient() == null) return;
        var targets = targets(in.recipient(), me.getName());
        if (targets == null) return;
        for (var name : targets)
            if (!name.equals(me.getName())) out.convertAndSendToUser(name, "/queue/typing", new Typing(me.getName(), in.recipient()));
    }

    /** Relays WebRTC call setup between friends. My own tabs get a copy so they can stop ringing. */
    @MessageMapping("/call")
    void call(Signal in, Principal me) {
        if (in.to() == null || in.to().equals(me.getName()) || in.callId() == null || in.callId().length() > 64
                || in.type() == null || !java.util.List.of("offer", "answer", "end").contains(in.type())
                || in.sdp() != null && in.sdp().length() > 30000 || !friendships.areFriends(me.getName(), in.to())) return;
        var signal = new Signal(me.getName(), in.to(), in.type(), in.callId(), in.sdp());
        out.convertAndSendToUser(in.to(), "/queue/call", signal);
        out.convertAndSendToUser(me.getName(), "/queue/call", signal);
        if (in.type().equals("offer")) push.send(java.util.List.of(in.to()), me.getName(), 30);
    }

    private java.util.List<String> targets(String recipient, String me) {
        if (recipient.startsWith("g-"))
            return groups.findById(recipient).filter(g -> g.members().contains(me)).map(Group::members).orElse(null);
        return friendships.areFriends(me, recipient) ? java.util.List.of(recipient, me) : null;
    }

    private boolean sameChat(Message m, String me, String recipient) {
        if (recipient.startsWith("g-")) return m.recipient().equals(recipient);
        return m.sender().equals(me) && m.recipient().equals(recipient)
            || m.sender().equals(recipient) && m.recipient().equals(me);
    }
}
