package com.example.chat;

import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.domain.Sort.Direction;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.index.Index;

/** Indexes for chat history: 1-1 chats filter on both names, group chats on the recipient. */
@Configuration
class Indexes {
    @Bean ApplicationRunner messageIndexes(MongoTemplate mongo) {
        return args -> {
            var messages = mongo.indexOps(Message.class);
            messages.ensureIndex(new Index().on("sender", Direction.ASC).on("recipient", Direction.ASC).on("_id", Direction.DESC));
            messages.ensureIndex(new Index().on("recipient", Direction.ASC).on("_id", Direction.DESC));
        };
    }
}
