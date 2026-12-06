CREATE TABLE reply_contacts (
  chat INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK(channel IN ('email','sms')),
  destination TEXT NOT NULL, consent_at INTEGER NOT NULL, generation TEXT NOT NULL,
  verified_at INTEGER, challenge TEXT, code_hash TEXT, code_until INTEGER,
  tries INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE reply_deliveries (
  message INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
  chat INTEGER NOT NULL REFERENCES reply_contacts(chat) ON DELETE CASCADE,
  generation TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'waiting',
  due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, lease TEXT,
  return_key TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL, redeemed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX reply_due ON reply_deliveries(state,due);
CREATE INDEX reply_chat ON reply_deliveries(chat,message);
CREATE TRIGGER queue_unread_reply AFTER INSERT ON messages WHEN NEW.side='agent' BEGIN
  INSERT INTO reply_deliveries(message,chat,generation,due,return_key,expires)
  SELECT NEW.id,NEW.chat,generation,unixepoch()+60,lower(hex(randomblob(32))),unixepoch()+604800
  FROM reply_contacts WHERE chat=NEW.chat AND verified_at IS NOT NULL;
END;
CREATE TRIGGER clear_replaced_contact AFTER UPDATE OF generation ON reply_contacts
WHEN NEW.generation<>OLD.generation BEGIN
  DELETE FROM reply_deliveries WHERE chat=NEW.chat;
END;
CREATE TABLE verification_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX verification_expiry ON verification_limits(expires);
