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
    Socket(Jwt jwt) { this.jwt = jwt; }

    public void registerStompEndpoints(StompEndpointRegistry r) {
        r.addEndpoint("/ws").setAllowedOrigins("http://localhost:3000");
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
                } else if (cmd == StompCommand.SUBSCRIBE && !"/user/queue/messages".equals(dest)
                        || cmd == StompCommand.SEND && !"/app/chat".equals(dest)) {
                    throw new IllegalArgumentException("Destination not allowed");
                }
                return m;
            }
        });
    }
}

record Outgoing(String recipient, String content) {}

@Controller
class ChatController {
    private final Messages messages; private final Friendships friendships; private final Groups groups; private final SimpMessagingTemplate out;
    ChatController(Messages m, Friendships f, Groups g, SimpMessagingTemplate o) { messages = m; friendships = f; groups = g; out = o; }

    @MessageMapping("/chat")
    void send(Outgoing in, Principal me) {
        if (in.content() == null || in.content().isBlank() || in.content().length() > 2000 || in.recipient() == null) return;
        java.util.List<String> targets;
        if (in.recipient().startsWith("g-")) {
            var group = groups.findById(in.recipient()).orElse(null);
            if (group == null || !group.members().contains(me.getName())) return;
            targets = group.members();
        } else {
            if (!friendships.areFriends(me.getName(), in.recipient())) return;
            targets = java.util.List.of(in.recipient(), me.getName());
        }
        var saved = messages.save(new Message(null, me.getName(), in.recipient(), in.content().strip(), Instant.now(), null));
        for (var name : targets) out.convertAndSendToUser(name, "/queue/messages", saved);
    }
}
