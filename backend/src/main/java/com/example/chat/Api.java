package com.example.chat;

import java.security.Principal;
import java.util.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

record Credentials(String username, String password) {}
record Friend(String username, boolean online) {}
record NewGroup(String name, List<String> members) {}
record Contacts(List<Friend> friends, List<String> requests) {}

@RestController
@RequestMapping("/api")
class Api {
    private final Users users; private final Messages messages;
    private final BCryptPasswordEncoder encoder; private final Jwt jwt;
    private final Friendships friendships; private final SimpUserRegistry online; private final Groups groups;
    Api(Users u, Messages m, BCryptPasswordEncoder e, Jwt j, Friendships f, SimpUserRegistry o, Groups g) {
        groups = g;
        users = u; messages = m; encoder = e; jwt = j; friendships = f; online = o;
    }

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

    @GetMapping("/friends")
    Contacts friends(Principal me) {
        var friends = new ArrayList<Friend>();
        var requests = new ArrayList<String>();
        for (var f : friendships.findByFromOrTo(me.getName(), me.getName())) {
            var other = f.from().equals(me.getName()) ? f.to() : f.from();
            if (f.accepted()) friends.add(new Friend(other, online.getUser(other) != null));
            else if (f.to().equals(me.getName())) requests.add(other);
        }
        return new Contacts(friends, requests);
    }

    /** Sends a request, or accepts the one the other person already sent. */
    @PostMapping("/friends/{other}")
    void addFriend(@PathVariable String other, Principal me) {
        if (other.equals(me.getName())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        if (!users.existsById(other)) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var id = Friendship.key(me.getName(), other);
        var existing = friendships.findById(id).orElse(null);
        if (existing == null) friendships.save(new Friendship(id, me.getName(), other, false));
        else if (existing.to().equals(me.getName())) friendships.save(new Friendship(id, other, me.getName(), true));
    }

    /** Unfriends, declines a request, or cancels one I sent. */
    @DeleteMapping("/friends/{other}")
    void removeFriend(@PathVariable String other, Principal me) {
        friendships.deleteById(Friendship.key(me.getName(), other));
    }

    /** Anyone can remove themselves; only the owner (first member) can remove others. */
    @DeleteMapping("/groups/{id}/members/{name}")
    void removeMember(@PathVariable String id, @PathVariable String name, Principal me) {
        var group = memberGroup(id, me.getName());
        if (!name.equals(me.getName()) && !group.members().get(0).equals(me.getName()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        var members = new ArrayList<>(group.members());
        members.remove(name);
        if (members.isEmpty()) groups.deleteById(id);
        else groups.save(new Group(id, group.name(), members));
    }

    @GetMapping("/groups")
    List<Group> groups(Principal me) { return groups.findByMembers(me.getName()); }

    @PostMapping("/groups")
    Group createGroup(@RequestBody NewGroup in, Principal me) {
        if (in.name() == null || in.name().isBlank() || in.name().length() > 50
                || in.members() == null || in.members().isEmpty() || in.members().size() > 49)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var members = new LinkedHashSet<String>();
        members.add(me.getName());
        for (var name : in.members()) {
            requireFriend(me.getName(), name);
            members.add(name);
        }
        return groups.insert(new Group("g-" + UUID.randomUUID(), in.name().strip(), List.copyOf(members)));
    }

    @PostMapping("/groups/{id}/members/{name}")
    Group addMember(@PathVariable String id, @PathVariable String name, Principal me) {
        var group = memberGroup(id, me.getName());
        requireFriend(me.getName(), name);
        var members = new LinkedHashSet<>(group.members());
        members.add(name);
        if (members.size() > 50) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return groups.save(new Group(id, group.name(), List.copyOf(members)));
    }

    private void requireFriend(String me, String other) {
        if (!friendships.areFriends(me, other)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private Group memberGroup(String id, String me) {
        return groups.findById(id).filter(g -> g.members().contains(me))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
    }

    @GetMapping("/messages/{other}")
    List<Message> history(@PathVariable String other, Principal me) {
        List<Message> found;
        if (other.startsWith("g-")) {
            memberGroup(other, me.getName());
            found = messages.findByRecipient(other, PageRequest.of(0, 50, Sort.by(Sort.Direction.DESC, "sentAt")));
        } else {
            requireFriend(me.getName(), other);
            found = messages.latest(me.getName(), other, PageRequest.of(0, 50));
        }
        var list = new ArrayList<>(found);
        Collections.reverse(list);
        return list;
    }
}
