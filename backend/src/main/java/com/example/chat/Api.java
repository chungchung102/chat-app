package com.example.chat;

import java.security.Principal;
import java.util.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

record Credentials(String username, String password) {}

@RestController
@RequestMapping("/api")
class Api {
    private final Users users; private final Messages messages;
    private final BCryptPasswordEncoder encoder; private final Jwt jwt;
    Api(Users u, Messages m, BCryptPasswordEncoder e, Jwt j) { users = u; messages = m; encoder = e; jwt = j; }

    @PostMapping("/auth/register")
    Map<String, String> register(@RequestBody Credentials c) {
        if (c.username() == null || !c.username().matches("[a-z0-9_]{3,20}")
                || c.password() == null || c.password().length() < 6 || c.password().length() > 64)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        try { users.insert(new User(c.username(), encoder.encode(c.password()))); }
        catch (org.springframework.dao.DuplicateKeyException e) { throw new ResponseStatusException(HttpStatus.CONFLICT); }
        return token(c.username());
    }

    @PostMapping("/auth/login")
    Map<String, String> login(@RequestBody Credentials c) {
        if (c.username() == null || c.password() == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var user = users.findById(c.username())
            .filter(u -> encoder.matches(c.password(), u.passwordHash()))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        return token(user.username());
    }

    private Map<String, String> token(String name) { return Map.of("username", name, "token", jwt.create(name)); }

    @GetMapping("/users")
    List<String> users(Principal me) {
        return users.findAll().stream().map(User::username).filter(n -> !n.equals(me.getName())).toList();
    }

    @GetMapping("/messages/{other}")
    List<Message> history(@PathVariable String other, Principal me) {
        var list = new ArrayList<>(messages.latest(me.getName(), other, PageRequest.of(0, 50)));
        Collections.reverse(list);
        return list;
    }
}
