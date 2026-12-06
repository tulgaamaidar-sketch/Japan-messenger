CREATE TABLE chats (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, jp TEXT NOT NULL, initial TEXT NOT NULL,
  color TEXT NOT NULL, label TEXT NOT NULL, topic TEXT NOT NULL DEFAULT 'general',
  unread INTEGER NOT NULL DEFAULT 1, closed INTEGER NOT NULL DEFAULT 0, token TEXT UNIQUE
);
CREATE TABLE messages (
  id INTEGER PRIMARY KEY, chat INTEGER NOT NULL REFERENCES chats(id), side TEXT NOT NULL,
  ko TEXT NOT NULL, ja TEXT NOT NULL, stamp INTEGER NOT NULL, nonce TEXT,
  file_key TEXT, file_type TEXT, UNIQUE(chat,nonce)
);
CREATE INDEX messages_chat_order ON messages(chat, stamp DESC, id DESC);
CREATE UNIQUE INDEX messages_file ON messages(file_key) WHERE file_key IS NOT NULL;
CREATE TABLE suggestions(message INTEGER PRIMARY KEY REFERENCES messages(id), ko TEXT NOT NULL, lease TEXT, until INTEGER);
CREATE TABLE inbox_revision (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL);
INSERT INTO inbox_revision VALUES (1,0);
CREATE TRIGGER chat_insert AFTER INSERT ON chats BEGIN UPDATE inbox_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER chat_update AFTER UPDATE ON chats BEGIN UPDATE inbox_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER message_insert AFTER INSERT ON messages BEGIN UPDATE inbox_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER message_update AFTER UPDATE ON messages BEGIN UPDATE inbox_revision SET revision=revision+1 WHERE id=1; END;
