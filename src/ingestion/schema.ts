import type { Database } from "bun:sqlite";

/** A run still marked 'running' after this long was killed, not still working. */
export const ABANDONED_RUN_HOURS = 6;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS sync_run (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  state TEXT NOT NULL DEFAULT 'running' CHECK (state IN ('running', 'success', 'failed', 'abandoned')),
  events_fetched INTEGER NOT NULL DEFAULT 0,
  events_created INTEGER NOT NULL DEFAULT 0,
  events_updated INTEGER NOT NULL DEFAULT 0,
  events_delisted INTEGER NOT NULL DEFAULT 0,
  error TEXT
) STRICT;

-- One row per source per run. sync_run's totals cannot say which source went
-- quiet, which is what a degraded scraper looks like. Only an 'ok' outcome may delist.
CREATE TABLE IF NOT EXISTS sync_run_source (
  sync_run_id TEXT NOT NULL REFERENCES sync_run(id),
  source TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'unhealthy', 'failed')),
  items_fetched INTEGER NOT NULL DEFAULT 0,
  occurrences INTEGER NOT NULL DEFAULT 0,
  missing_venue INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  PRIMARY KEY (sync_run_id, source)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_sync_run_source_health ON sync_run_source(source, outcome);

-- Cold, for debugging and replay only. One row per changed record body.
CREATE TABLE IF NOT EXISTS raw_payload (
  id TEXT PRIMARY KEY,
  sync_run_id TEXT NOT NULL REFERENCES sync_run(id),
  source TEXT NOT NULL,
  source_event_id TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  body TEXT NOT NULL,
  content_hash TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS idx_raw_payload_identity ON raw_payload(source, source_event_id, fetched_at);
CREATE INDEX IF NOT EXISTS idx_raw_payload_fetched_at ON raw_payload(fetched_at);
`;

export function migrate(db: Database): void {
  db.exec(SCHEMA_SQL);
}
