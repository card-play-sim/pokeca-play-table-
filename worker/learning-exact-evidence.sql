-- Optional additive migration of the SAME existing D1. Run only after
-- independent verification. No base match rows or policy rows are changed.
CREATE TABLE IF NOT EXISTS learning_exact_evidence (
 client_id TEXT NOT NULL, match_id TEXT NOT NULL, digest TEXT NOT NULL,
 payload TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>0 AND bytes<=4096),
 created_day TEXT NOT NULL, PRIMARY KEY(client_id,match_id),
 FOREIGN KEY(client_id,match_id) REFERENCES learning_matches(client_id,match_id)
);
CREATE INDEX IF NOT EXISTS learning_exact_day ON learning_exact_evidence(created_day);
CREATE TRIGGER IF NOT EXISTS learning_exact_before BEFORE INSERT ON learning_exact_evidence
WHEN NOT EXISTS(SELECT 1 FROM learning_exact_evidence WHERE client_id=NEW.client_id AND match_id=NEW.match_id)
BEGIN
 SELECT RAISE(ABORT,'LEARNING_PARENT') WHERE NOT EXISTS(SELECT 1 FROM learning_matches WHERE client_id=NEW.client_id AND match_id=NEW.match_id);
 SELECT RAISE(ABORT,'LEARNING_RECORD_CAP') WHERE (SELECT bytes FROM learning_matches WHERE client_id=NEW.client_id AND match_id=NEW.match_id)+NEW.bytes>32768;
 SELECT RAISE(ABORT,'LEARNING_CAP') WHERE (SELECT bytes+NEW.bytes>max_bytes FROM learning_usage WHERE id=1);
 SELECT RAISE(ABORT,'LEARNING_DAILY_CAP') WHERE (SELECT COUNT(*) FROM learning_exact_evidence WHERE created_day=NEW.created_day)>=1000;
END;
CREATE TRIGGER IF NOT EXISTS learning_exact_after AFTER INSERT ON learning_exact_evidence
BEGIN
 UPDATE learning_usage SET bytes=bytes+NEW.bytes WHERE id=1;
END;
