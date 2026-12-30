-- pokeca-learning initial schema v1. No real match records or approved policies.
CREATE TABLE IF NOT EXISTS learning_usage (
 id INTEGER PRIMARY KEY CHECK(id=1), bytes INTEGER NOT NULL DEFAULT 0, max_bytes INTEGER NOT NULL DEFAULT 350000000
);
INSERT OR IGNORE INTO learning_usage (id,bytes,max_bytes) VALUES(1,0,350000000);
CREATE TABLE IF NOT EXISTS learning_daily (
 day TEXT PRIMARY KEY, writes INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS learning_matches (
 client_id TEXT NOT NULL, match_id TEXT NOT NULL, digest TEXT NOT NULL UNIQUE,
 regulation TEXT NOT NULL, engine_version TEXT NOT NULL, ai_version TEXT NOT NULL,
 payload TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>0 AND bytes<=32768),
 created_day TEXT NOT NULL, PRIMARY KEY(client_id,match_id)
);
CREATE INDEX IF NOT EXISTS learning_regulation ON learning_matches(regulation,engine_version);
CREATE TRIGGER IF NOT EXISTS learning_before_insert BEFORE INSERT ON learning_matches
WHEN NOT EXISTS(SELECT 1 FROM learning_matches WHERE digest=NEW.digest OR (client_id=NEW.client_id AND match_id=NEW.match_id))
BEGIN
 SELECT RAISE(ABORT,'LEARNING_CAP') WHERE (SELECT bytes+NEW.bytes>max_bytes FROM learning_usage WHERE id=1);
 SELECT RAISE(ABORT,'LEARNING_DAILY_CAP') WHERE (SELECT COALESCE((SELECT writes FROM learning_daily WHERE day=NEW.created_day),0))>=1000;
END;
CREATE TRIGGER IF NOT EXISTS learning_after_insert AFTER INSERT ON learning_matches
BEGIN
 UPDATE learning_usage SET bytes=bytes+NEW.bytes WHERE id=1;
 INSERT INTO learning_daily(day,writes) VALUES(NEW.created_day,1) ON CONFLICT(day) DO UPDATE SET writes=writes+1;
END;
-- No automatic deletion; archival/retirement is a separately authorized administrator operation.

CREATE TABLE IF NOT EXISTS approved_learning_policy(
 regulation TEXT NOT NULL,engine_version TEXT NOT NULL, policy_version TEXT NOT NULL,
 evidence_sha TEXT NOT NULL, approved INTEGER NOT NULL CHECK(approved IN(0,1)),
 PRIMARY KEY(regulation,engine_version)
);
-- Optional follow-on migration (do not run until the initial D1 schema is confirmed).
-- The registry grants approval; model payload is data only, never executable code.
CREATE TABLE IF NOT EXISTS learning_policy_profiles(
 policy_version TEXT PRIMARY KEY NOT NULL CHECK(length(policy_version)=64),
 regulation TEXT NOT NULL,
 engine_version TEXT NOT NULL CHECK(length(engine_version)=64),
 base_policy TEXT NOT NULL CHECK(length(base_policy)=64),
 model_json TEXT NOT NULL CHECK(length(CAST(model_json AS BLOB))<=32768)
);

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
