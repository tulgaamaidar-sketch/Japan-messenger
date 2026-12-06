ALTER TABLE messages ADD COLUMN line_message_id TEXT;
CREATE UNIQUE INDEX line_incoming_id ON messages(line_message_id) WHERE line_message_id IS NOT NULL;
ALTER TABLE messages ADD COLUMN line_state TEXT;

DROP TRIGGER queue_unread_reply;
CREATE TRIGGER queue_channel_reply AFTER INSERT ON messages WHEN NEW.side='agent' BEGIN
  INSERT INTO reply_deliveries(message,chat,generation,due,return_key,expires)
  SELECT NEW.id,NEW.chat,generation,unixepoch()+CASE WHEN channel='line' THEN 0 ELSE 60 END,
    lower(hex(randomblob(32))),unixepoch()+604800
  FROM reply_contacts WHERE chat=NEW.chat AND verified_at IS NOT NULL;
  UPDATE messages SET line_state='waiting' WHERE id=NEW.id AND EXISTS
    (SELECT 1 FROM reply_contacts WHERE chat=NEW.chat AND channel='line' AND verified_at IS NOT NULL);
END;

CREATE TRIGGER line_delivery_state AFTER UPDATE OF state ON reply_deliveries
WHEN NEW.state<>OLD.state BEGIN
  UPDATE messages SET line_state=NEW.state WHERE id=NEW.message AND line_state IS NOT NULL;
END;
CREATE TRIGGER line_delivery_revoked AFTER DELETE ON reply_deliveries BEGIN
  UPDATE messages SET line_state='cancelled' WHERE id=OLD.message AND line_state IN ('waiting','sending');
END;

CREATE TABLE line_disconnects (recipient TEXT PRIMARY KEY, last_block_ms INTEGER NOT NULL);
CREATE TRIGGER new_line_contact AFTER INSERT ON reply_contacts WHEN NEW.channel='line' BEGIN
  UPDATE inbox_revision SET revision=revision+1 WHERE id=1;
  UPDATE chats SET revision=(SELECT revision FROM inbox_revision WHERE id=1) WHERE id=NEW.chat;
END;
CREATE TRIGGER changed_line_contact AFTER UPDATE OF generation ON reply_contacts WHEN OLD.channel='line' OR NEW.channel='line' BEGIN
  UPDATE inbox_revision SET revision=revision+1 WHERE id=1;
  UPDATE chats SET revision=(SELECT revision FROM inbox_revision WHERE id=1) WHERE id=NEW.chat;
END;
CREATE TRIGGER removed_line_contact AFTER DELETE ON reply_contacts WHEN OLD.channel='line' BEGIN
  UPDATE inbox_revision SET revision=revision+1 WHERE id=1;
  UPDATE chats SET revision=(SELECT revision FROM inbox_revision WHERE id=1) WHERE id=OLD.chat;
END;
