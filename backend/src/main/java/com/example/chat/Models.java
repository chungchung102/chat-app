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
record Message(@Id String id, String sender, String recipient, String content, Instant sentAt) {}

interface Users extends MongoRepository<User, String> {}

interface Messages extends MongoRepository<Message, String> {
    @Query(value = "{$or: [{sender: ?0, recipient: ?1}, {sender: ?1, recipient: ?0}]}", sort = "{sentAt: -1}")
    List<Message> latest(String a, String b, org.springframework.data.domain.Pageable page);
}
