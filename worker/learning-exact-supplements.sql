-- Optional migration after learning-schema.sql. Apply only with administrator approval.
-- Source records remain immutable; supplemental evidence uses the same counters.
CREATE TABLE IF NOT EXISTS learning_exact_supplements(
 client_id TEXT NOT NULL,match_id TEXT NOT NULL,chunk_index INTEGER NOT NULL CHECK(chunk_index BETWEEN 0 AND 31),
 digest TEXT NOT NULL UNIQUE,regulation TEXT NOT NULL,engine_version TEXT NOT NULL,ai_version TEXT NOT NULL,
 payload TEXT NOT NULL, pair_count INTEGER NOT NULL CHECK(pair_count BETWEEN 1 AND 32),
 bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 4352 AND bytes=length(CAST(payload AS BLOB))),
 created_day TEXT NOT NULL, PRIMARY KEY(client_id,match_id,chunk_index)
);
CREATE INDEX IF NOT EXISTS learning_exact_regulation ON learning_exact_supplements(regulation);
CREATE TRIGGER IF NOT EXISTS learning_exact_before_insert BEFORE INSERT ON learning_exact_supplements
WHEN NOT EXISTS(SELECT 1 FROM learning_exact_supplements WHERE digest=NEW.digest OR
 (client_id=NEW.client_id AND match_id=NEW.match_id AND chunk_index=NEW.chunk_index))
BEGIN
 SELECT RAISE(ABORT,'EXACT_SOURCE') WHERE NOT EXISTS(SELECT 1 FROM learning_matches WHERE client_id=NEW.client_id AND match_id=NEW.match_id AND regulation=NEW.regulation AND engine_version=NEW.engine_version AND ai_version=NEW.ai_version);
 SELECT RAISE(ABORT,'EXACT_PAIR_LIMIT') WHERE COALESCE((SELECT SUM(pair_count) FROM learning_exact_supplements WHERE client_id=NEW.client_id AND match_id=NEW.match_id),0)+NEW.pair_count>32;
 SELECT RAISE(ABORT,'LEARNING_CAP') WHERE NOT EXISTS(SELECT 1 FROM learning_usage WHERE id=1 AND bytes+NEW.bytes<=min(max_bytes,350000000));
 SELECT RAISE(ABORT,'LEARNING_DAILY_CAP') WHERE COALESCE((SELECT writes FROM learning_daily WHERE day=NEW.created_day),0)>=1000;
END;
CREATE TRIGGER IF NOT EXISTS learning_exact_after_insert AFTER INSERT ON learning_exact_supplements BEGIN
 UPDATE learning_usage SET bytes=bytes+NEW.bytes WHERE id=1;
 INSERT INTO learning_daily(day,writes) VALUES(NEW.created_day,1) ON CONFLICT(day) DO UPDATE SET writes=writes+1;
END;
