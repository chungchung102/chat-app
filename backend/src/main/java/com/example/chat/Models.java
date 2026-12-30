package com.example.chat;

import java.time.Instant;
import java.util.List;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;
import org.springframework.data.mongodb.repository.MongoRepository;
import org.springframework.data.mongodb.repository.Query;

@Document("users")
record User(@Id String username, String passwordHash) {}

@Document("messages")
record Message(@Id String id, String sender, String recipient, String content, Instant sentAt, Attachment file,
    String replyTo, Boolean recalled, java.util.Map<String, String> reactions) {}

record Attachment(String id, String name, String type, long size) {}

@Document("friendships")
record Friendship(@Id String id, String from, String to, boolean accepted) {
    static String key(String a, String b) { return a.compareTo(b) < 0 ? a + ":" + b : b + ":" + a; }
}

interface Friendships extends MongoRepository<Friendship, String> {
    List<Friendship> findByFromOrTo(String from, String to);
    default boolean areFriends(String a, String b) {
        return findById(Friendship.key(a, b)).map(Friendship::accepted).orElse(false);
    }
}

/** Group ids start with "g-", which no username can, so Message.recipient holds either one. */
@Document("groups")
record Group(@Id String id, String name, List<String> members) {}

interface Groups extends MongoRepository<Group, String> {
    List<Group> findByMembers(String username);
}

interface Users extends MongoRepository<User, String> {}

interface Messages extends MongoRepository<Message, String> {
    List<Message> findByRecipient(String recipient, org.springframework.data.domain.Pageable page);

    @Query(value = "{$or: [{sender: ?0, recipient: ?1}, {sender: ?1, recipient: ?0}]}", sort = "{sentAt: -1}")
    List<Message> latest(String a, String b, org.springframework.data.domain.Pageable page);
}
