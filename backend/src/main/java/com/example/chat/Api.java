package com.example.chat;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.time.Instant;
import org.bson.types.ObjectId;
import org.springframework.core.io.Resource;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.data.mongodb.gridfs.GridFsTemplate;
import org.springframework.http.*;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.web.multipart.MultipartFile;
import java.util.*;
import org.springframework.data.domain.Sort;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

record Credentials(String username, String password, String email) {}
record GoogleLogin(String credential) {}
record Friend(String username, boolean online) {}
record NewGroup(String name, List<String> members) {}
record Contacts(List<Friend> friends, List<String> requests, List<String> sent) {}

@RestController
@RequestMapping("/api")
class Api {
    private final Users users; private final Messages messages;
    private final BCryptPasswordEncoder encoder; private final Jwt jwt;
    private final Friendships friendships; private final SimpUserRegistry online; private final Google google; private final Push push; private final Groups groups; private final GridFsTemplate files; private final SimpMessagingTemplate out; private final MongoTemplate mongo;
    Api(Users u, Messages m, BCryptPasswordEncoder e, Jwt j, Friendships f, SimpUserRegistry o, Groups g, GridFsTemplate fs, SimpMessagingTemplate o2, MongoTemplate mt, Google gg, Push p) {
        push = p;
        google = gg;
        files = fs; out = o2; mongo = mt;
        groups = g;
        users = u; messages = m; encoder = e; jwt = j; friendships = f; online = o;
    }

    @PostMapping("/auth/register")
    Map<String, String> register(@RequestBody Credentials c) {
        if (c.username() == null || !c.username().matches("[a-z0-9_]{3,20}")
                || c.password() == null || c.password().length() < 6 || c.password().length() > 64)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var email = c.email() == null ? "" : c.email().strip().toLowerCase();
        if (email.length() > 100 || !email.matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        if (users.existsByEmail(email)) throw new ResponseStatusException(HttpStatus.CONFLICT);
        try { users.insert(new User(c.username(), encoder.encode(c.password()), email, null)); }
        catch (org.springframework.dao.DuplicateKeyException e) { throw new ResponseStatusException(HttpStatus.CONFLICT); }
        return token(c.username());
    }

    @PostMapping("/auth/login")
    Map<String, String> login(@RequestBody Credentials c) {
        if (c.username() == null || c.password() == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var id = c.username().strip();
        limitLogin(id.toLowerCase());
        var user = (id.contains("@") ? users.findByEmail(id.toLowerCase()) : users.findById(id))
            .filter(u -> encoder.matches(c.password(), u.passwordHash()))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        return token(user.username());
    }

    private final Map<String, long[]> logins = new java.util.concurrent.ConcurrentHashMap<>();

    /** Slows password guessing: 10 attempts per account each minute. */
    private void limitLogin(String id) {
        long minute = System.currentTimeMillis() / 60_000;
        logins.values().removeIf(v -> v[0] != minute);
        var count = logins.compute(id, (k, v) -> v == null || v[0] != minute ? new long[] {minute, 1} : new long[] {minute, v[1] + 1});
        if (count[1] > 10) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
    }

    @GetMapping("/auth/google")
    Map<String, String> googleConfig() { return Map.of("clientId", google.clientId); }

    /** Signs in with Google, creating the account on first use. */
    @PostMapping("/auth/google")
    Map<String, String> googleLogin(@RequestBody GoogleLogin in) {
        if (google.clientId.isBlank() || in.credential() == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        GoogleAccount account;
        try { account = google.verify(in.credential()); }
        catch (Exception e) { throw new ResponseStatusException(HttpStatus.UNAUTHORIZED); }
        var known = users.findFirstByGoogleId(account.id());
        if (known.isPresent()) return token(known.get().username());
        // Registration does not verify email, so never link to an existing account automatically.
        if (users.existsByEmail(account.email())) throw new ResponseStatusException(HttpStatus.CONFLICT);
        var base = account.email().split("@")[0].replaceAll("[^a-z0-9_]", "");
        base = base.length() < 3 ? "user" : base.substring(0, Math.min(base.length(), 15));
        var name = base;
        for (int i = 0; i < 5; i++) {
            try {
                users.insert(new User(name, null, account.email(), account.id()));
                return token(name);
            } catch (org.springframework.dao.DuplicateKeyException e) {
                name = base + "_" + java.util.concurrent.ThreadLocalRandom.current().nextInt(1000, 10000);
            }
        }
        throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    private Map<String, String> token(String name) { return Map.of("username", name, "token", jwt.create(name)); }

    @GetMapping("/friends")
    Contacts friends(Principal me) {
        var friends = new ArrayList<Friend>();
        var requests = new ArrayList<String>();
        var sent = new ArrayList<String>();
        for (var f : friendships.findByFromOrTo(me.getName(), me.getName())) {
            var other = f.from().equals(me.getName()) ? f.to() : f.from();
            if (f.accepted()) friends.add(new Friend(other, online.getUser(other) != null));
            else if (f.to().equals(me.getName())) requests.add(other);
            else sent.add(other);
        }
        return new Contacts(friends, requests, sent);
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

    @PostMapping("/messages/{other}/files")
    void sendFile(@PathVariable String other, @RequestParam("file") MultipartFile upload, Principal me) throws IOException {
        List<String> targets;
        if (other.startsWith("g-")) targets = memberGroup(other, me.getName()).members();
        else {
            requireFriend(me.getName(), other);
            targets = List.of(other, me.getName());
        }
        if (upload.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var name = Optional.ofNullable(upload.getOriginalFilename()).filter(n -> !n.isBlank()).orElse("file");
        var type = Optional.ofNullable(upload.getContentType()).orElse("application/octet-stream");
        String fileId;
        try (var in = upload.getInputStream()) { fileId = files.store(in, name, type).toHexString(); }
        var saved = messages.save(new Message(null, me.getName(), other, "", Instant.now(),
            new Attachment(fileId, name, type, upload.getSize()), null, false, null));
        for (var target : targets) out.convertAndSendToUser(target, "/queue/messages", saved);
        push.send(targets, me.getName(), 86400);
    }

    /** Looked up by message id, so the same access rules as the chat apply. */
    @GetMapping("/files/{messageId}")
    ResponseEntity<Resource> download(@PathVariable String messageId, Principal me) {
        var m = messages.findById(messageId).filter(x -> x.file() != null)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (m.recipient().startsWith("g-")) memberGroup(m.recipient(), me.getName());
        else if (!me.getName().equals(m.sender()) && !me.getName().equals(m.recipient()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        else requireFriend(m.sender(), m.recipient());
        var stored = files.findOne(new Query(Criteria.where("_id").is(new ObjectId(m.file().id()))));
        if (stored == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return ResponseEntity.ok()
            .contentType(MediaType.APPLICATION_OCTET_STREAM)
            .header(HttpHeaders.CONTENT_DISPOSITION,
                ContentDisposition.attachment().filename(m.file().name(), StandardCharsets.UTF_8).build().toString())
            .body(files.getResource(stored));
    }

    @PostMapping("/messages/{id}/recall")
    void recall(@PathVariable String id, Principal me) {
        var m = message(id);
        var targets = audience(m, me.getName());
        if (!m.sender().equals(me.getName())) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        change(id, new Update().set("recalled", true).set("content", "").unset("file").unset("reactions"), targets);
        if (m.file() != null) files.delete(new Query(Criteria.where("_id").is(new ObjectId(m.file().id()))));
    }

    /** Sending the same emoji again removes it. */
    @PostMapping("/messages/{id}/reaction")
    void react(@PathVariable String id, @RequestParam String emoji, Principal me) {
        if (!List.of("👍", "❤️", "😂", "😮", "😢").contains(emoji)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var m = message(id);
        var targets = audience(m, me.getName());
        var field = "reactions." + me.getName();
        var same = m.reactions() != null && emoji.equals(m.reactions().get(me.getName()));
        change(id, same ? new Update().unset(field) : new Update().set(field, emoji), targets);
    }

    private Message message(String id) {
        return messages.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private List<String> audience(Message m, String me) {
        if (m.recipient().startsWith("g-")) return memberGroup(m.recipient(), me).members();
        if (!me.equals(m.sender()) && !me.equals(m.recipient())) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        requireFriend(m.sender(), m.recipient());
        return List.of(m.sender(), m.recipient());
    }

    /** Atomic update that never touches a recalled message. */
    private void change(String id, Update update, List<String> targets) {
        mongo.updateFirst(new Query(Criteria.where("_id").is(id).and("recalled").ne(true)), update, Message.class);
        var fresh = message(id);
        for (var target : targets) out.convertAndSendToUser(target, "/queue/messages", fresh);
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

    /** The newest 50 messages, or the 50 before the message id in "before". */
    @GetMapping("/messages/{other}")
    List<Message> history(@PathVariable String other, @RequestParam(required = false) String before, Principal me) {
        Criteria chat;
        if (other.startsWith("g-")) {
            memberGroup(other, me.getName());
            chat = Criteria.where("recipient").is(other);
        } else {
            requireFriend(me.getName(), other);
            chat = new Criteria().orOperator(
                Criteria.where("sender").is(me.getName()).and("recipient").is(other),
                Criteria.where("sender").is(other).and("recipient").is(me.getName()));
        }
        var query = new Query(chat).with(Sort.by(Sort.Direction.DESC, "id")).limit(50);
        if (before != null) {
            if (!ObjectId.isValid(before)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            query.addCriteria(Criteria.where("id").lt(new ObjectId(before)));
        }
        var list = new ArrayList<>(mongo.find(query, Message.class));
        Collections.reverse(list);
        return list;
    }
}
