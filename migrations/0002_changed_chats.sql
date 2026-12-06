ALTER TABLE chats ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
CREATE INDEX chats_by_revision ON chats(revision);
DROP TRIGGER chat_insert;
DROP TRIGGER chat_update;
DROP TRIGGER message_insert;
DROP TRIGGER message_update;
CREATE TRIGGER chat_insert AFTER INSERT ON chats BEGIN
  UPDATE inbox_revision SET revision=revision+1 WHERE id=1;
  UPDATE chats SET revision=(SELECT revision FROM inbox_revision WHERE id=1) WHERE id=NEW.id;
END;
CREATE TRIGGER chat_update AFTER UPDATE OF unread,closed,name,jp,label,topic ON chats BEGIN
  UPDATE inbox_revision SET revision=revision+1 WHERE id=1;
  UPDATE chats SET revision=(SELECT revision FROM inbox_revision WHERE id=1) WHERE id=NEW.id;
END;
CREATE TRIGGER message_insert AFTER INSERT ON messages BEGIN
  UPDATE inbox_revision SET revision=revision+1 WHERE id=1;
  UPDATE chats SET revision=(SELECT revision FROM inbox_revision WHERE id=1) WHERE id=NEW.chat;
END;
CREATE TRIGGER message_update AFTER UPDATE ON messages BEGIN
  UPDATE inbox_revision SET revision=revision+1 WHERE id=1;
  UPDATE chats SET revision=(SELECT revision FROM inbox_revision WHERE id=1) WHERE id=NEW.chat;
END;
