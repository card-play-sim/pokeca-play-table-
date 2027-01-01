-- Optional management-only migration. Run only after review/authorization.
-- Does not modify the existing five tables, triggers, policy rows or logs.
CREATE TABLE IF NOT EXISTS learning_cycle_control (
 regulation TEXT PRIMARY KEY,
 paused INTEGER NOT NULL DEFAULT 0 CHECK(paused IN(0,1)),
 owner TEXT NOT NULL DEFAULT '',
 lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS learning_cycle_progress (
 regulation TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN('dry','live')),
 engine_version TEXT NOT NULL, watermark TEXT NOT NULL,
 checked_at INTEGER NOT NULL, result_state TEXT NOT NULL,
 PRIMARY KEY(regulation,mode,engine_version)
);
