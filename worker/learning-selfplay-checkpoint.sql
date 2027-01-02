-- Optional existing-D1 management-only migration. No user records or
-- approved policy are touched; no new DB or paid service is required.
-- One compact aggregate checkpoint per regulation; no raw states or cards.
CREATE TABLE IF NOT EXISTS learning_selfplay_checkpoint (
 regulation TEXT PRIMARY KEY,
 batch_id TEXT NOT NULL CHECK(length(batch_id)=64),
 payload TEXT NOT NULL CHECK(length(CAST(payload AS BLOB))<=1048576),
 updated_at INTEGER NOT NULL
);
