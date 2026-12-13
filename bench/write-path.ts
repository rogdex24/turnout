/**
 * Reproduces the two sync-path measurements: SQLite write throughput and
 * dedupe scaling. Run against a scratch DB, or pass a path to size dedupe
 * against real data:
 *
 *   bun run bench/write-path.ts
 *   bun run bench/write-path.ts data/hydsocial.sqlite
 */

import { Database } from "bun:sqlite";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { groupDuplicates } from "../src/catalog/dedupe.js";
import type { ListingRow } from "../src/catalog/types.js";
import { migrate } from "../src/migrate.js";

const EVENTS = 800;

interface WriteCase {
  label: string;
  wal: boolean;
  batched: boolean;
}

function writePath({ label, wal, batched }: WriteCase): number {
  const db = new Database(join(tmpdir(), `hydsocial-bench-${label}-${randomUUID()}.sqlite`), {
    create: true,
    strict: true,
  });
  migrate(db);
  db.exec(`PRAGMA journal_mode = ${wal ? "WAL" : "DELETE"}`);
  const mode = db.query("PRAGMA journal_mode").get() as { journal_mode: string };
  assert.equal(mode.journal_mode, wal ? "wal" : "delete");

  const runId = randomUUID();
  const now = new Date().toISOString();
  db.prepare("INSERT INTO sync_run (id, started_at, state) VALUES (?, ?, 'running')").run(runId, now);

  const insertRaw = db.prepare(
    "INSERT INTO raw_payload (id, sync_run_id, source, source_event_id, fetched_at, body, content_hash) VALUES (?, ?, 'district', ?, ?, ?, ?)",
  );
  const { id: sourceId } = db.query("SELECT id FROM source WHERE key = 'district'").get() as { id: string };
  const upsert = db.prepare(`
    INSERT INTO listing (
      id, source_id, src_event_id, src_slot_id, src_slug, src_title, src_description, src_starts_at, src_ends_at, src_time_kind,
      src_venue_name, src_address, src_lat, src_lng, src_categories, src_tags, src_price_min, src_is_free, src_url,
      venue_id, category, area, content_hash, first_seen_at, last_seen_at, last_seen_run_id, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,NULL,'timed',?,?,?,?,?,?,?,?,?,NULL,'music',?,?,?,?,?,?)
    ON CONFLICT(source_id, src_event_id, src_slot_id) DO UPDATE SET src_title = excluded.src_title`);

  const work = () => {
    for (let i = 0; i < EVENTS; i += 1) {
      insertRaw.run(randomUUID(), runId, `e${i}`, now, JSON.stringify({ id: `e${i}`, blob: "x".repeat(400) }), "hash");
      upsert.run(
        randomUUID(),
        sourceId,
        `e${i}`,
        "s1",
        `e${i}`,
        `Event ${i}`,
        "d",
        now,
        `Venue ${i}`,
        "addr",
        17.4,
        78.3,
        '["music"]',
        "[]",
        500,
        0,
        "https://example.test",
        "gachibowli",
        "hash",
        now,
        now,
        runId,
        now,
      );
    }
  };

  const started = performance.now();
  if (batched) db.transaction(work)();
  else work();
  const elapsed = performance.now() - started;
  db.close();
  return elapsed;
}

const cases: WriteCase[] = [
  { label: "plain", wal: false, batched: false },
  { label: "tx", wal: false, batched: true },
  { label: "wal", wal: true, batched: false },
  { label: "waltx", wal: true, batched: true },
];
const [plain, tx, wal, walTx] = cases.map(writePath) as [number, number, number, number];

console.log(`SQLite write path, ${EVENTS} events (1 raw_payload insert + 1 listing upsert each)\n`);
console.log(`  DELETE, no transaction : ${plain.toFixed(0).padStart(5)} ms   baseline`);
console.log(`  DELETE, transaction    : ${tx.toFixed(0).padStart(5)} ms   ${(plain / tx).toFixed(0)}x`);
console.log(`  WAL,    no transaction : ${wal.toFixed(0).padStart(5)} ms   ${(plain / wal).toFixed(1)}x`);
console.log(`  WAL,    transaction    : ${walTx.toFixed(0).padStart(5)} ms   ${(plain / walTx).toFixed(0)}x`);

const dbPath = process.argv[2];
if (dbPath) {
  const db = new Database(dbPath, { readonly: true, strict: true });
  const select = `SELECT l.id, s.key AS source, l.src_event_id AS sourceEventId, l.src_title AS title, l.src_venue_name AS venueName,
                         l.src_starts_at AS startsAt, l.src_time_kind AS timeKind, l.first_seen_at AS firstSeenAt
                  FROM listing l JOIN source s ON s.id = l.source_id`;
  console.log(`\nDedupe scaling against ${dbPath}\n`);
  for (const [label, sql] of [
    ["active only", `${select} WHERE l.state='active'`],
    ["all rows", select],
  ] as const) {
    const rows = db.prepare(sql).all() as ListingRow[];
    const started = performance.now();
    const groups = groupDuplicates(rows);
    const elapsed = performance.now() - started;
    console.log(`  ${label.padEnd(12)} n=${String(rows.length).padStart(5)}  ${elapsed.toFixed(0).padStart(5)} ms  ${groups.size} groups`);
  }
  db.close();
}
