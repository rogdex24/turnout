import type { Database } from "bun:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { inferArea } from "../catalog/area.js";
import { classify } from "../catalog/category.js";
import { groupDuplicates } from "../catalog/dedupe.js";
import { LIVE_LISTING_SQL } from "../catalog/listability.js";
import { resolveOrganiserId } from "../catalog/organiser.js";
import { readPlace, sameDoor } from "../catalog/place.js";
import { eventPrice } from "../catalog/price.js";
import { eventTagWriter } from "../catalog/tag.js";
import type { ListingRow, Occurrence } from "../catalog/types.js";
import { resolveVenueId, venueArea } from "../catalog/venue.js";
import { decodeEntities } from "../utils/entities.js";
import { type FetchLike, type FetchLimits, limitedFetch } from "../utils/http.js";
import { DAY_MS, nextIstMidnight } from "../utils/time.js";
import { ulid } from "../utils/ulid.js";
import { checkSourceHealth, HEALTH_HISTORY_RUNS, HEALTH_NEW_LEVEL_RUNS } from "./health.js";
import { ABANDONED_RUN_HOURS } from "./schema.js";
import { SOURCE_ADAPTERS } from "./sources/registry.js";
import type { FetchedItem, SourceAdapter } from "./sources/types.js";

const RAW_PAYLOAD_RETENTION_DAYS = 30;
/** Items stored per write transaction. Small enough that a batch holds the write lock for well under a second. */
export const STORE_BATCH_ITEMS = 100;
const MISSED_RUNS_BEFORE_DELIST = 2;
/** The slot id of a source that has none of its own: the day of the start. */
const DAY_SLOT = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What one source gets in a run. The longest healthy one is District: 3 lists, up to 250 pages of events and about 40 listed ones, each
 * with a pause of 1.1 s, which is 5.4 minutes of pauses. That leaves 3 s for each page. The others ask for far fewer: Luma's limit
 * of 30 pages ends inside this however slow each one is. TimeoutStartSec in deploy/turnout-sync.service holds all of them one after another.
 */
export const SOURCE_LIMITS: FetchLimits = { requestMs: 30_000, totalMs: 20 * 60_000, maxBytes: 20 * 1024 * 1024 };

export interface SyncOptions {
  /** Must already be migrated: ingestion does not own the whole schema. */
  db: Database;
  fetchImpl?: FetchLike;
  sleepMs?: number;
  now?: () => Date;
  /** Bypasses every adapter's fetch entirely, keyed by source name. Used by tests. */
  fetchedBySource?: Record<string, FetchedItem[]>;
  /** Restrict which registry adapters run. Defaults to every registered source. */
  sources?: string[];
  /** Overrides the registry. Used by tests to run a fake adapter end to end. */
  adapters?: SourceAdapter[];
  /** Id for this run's sync_run row, so a caller that spawned the sync can find it. Defaults to a fresh uuid. */
  runId?: string;
  /** Directory of the database file, handed to adapters. Defaults to ./data. */
  dataDir?: string;
  /** Defaults to SOURCE_LIMITS. Used by tests. */
  limits?: FetchLimits;
}

export interface SyncResult {
  runId: string;
  /** `failed` when every source that was asked threw. */
  state: "success" | "failed";
  fetched: number;
  created: number;
  updated: number;
  delisted: number;
  /** Sources that threw during fetch; other sources still synced. */
  sourceErrors: Record<string, string>;
  /** Sources whose output collapsed against their recent median. Their rows are
   * still stored, but they are excluded from reconciliation so nothing is delisted. */
  unhealthySources: Record<string, string>;
}

export async function runSync(options: SyncOptions): Promise<SyncResult> {
  const { db } = options;

  const now = options.now ?? (() => new Date());
  const runId = options.runId ?? randomUUID();

  // A killed run leaves its row 'running' for ever, so the history reads as
  // though a sync is still in flight. Close out the stale ones first, with a
  // window wide enough not to disturb a genuinely concurrent run.
  db.prepare("UPDATE sync_run SET state = 'abandoned', finished_at = ? WHERE state = 'running' AND started_at < ?").run(
    now().toISOString(),
    new Date(now().getTime() - ABANDONED_RUN_HOURS * 60 * 60 * 1000).toISOString(),
  );

  db.prepare("INSERT INTO sync_run (id, started_at, state) VALUES (?, ?, 'running')").run(runId, now().toISOString());

  try {
    const adapters = options.adapters ?? SOURCE_ADAPTERS;
    const asked = options.fetchedBySource
      ? Object.keys(options.fetchedBySource)
      : selectAdapters(adapters, options.sources).map((a) => a.name);
    const disabled = disabledSources(db, asked);
    const { fetchedBySource, sourceErrors } = await gatherFetchedBySource(options, adapters, runId, disabled);
    for (const item of Object.values(fetchedBySource).flat()) {
      item.occurrences = item.occurrences.filter((occurrence) => hasWords(occurrence.title));
    }
    const fetched = Object.values(fetchedBySource).reduce((sum, items) => sum + items.length, 0);
    const unhealthySources = assessSourceHealth(db, runId, fetchedBySource, sourceErrors, disabled);
    // Only sources that both succeeded and look healthy may delist their rows.
    // A parser that quietly matches nothing produces an empty list, not an
    // error, and reconciling on that wipes the source out within two runs.
    const keepsRows = new Set(adapters.filter((adapter) => adapter.noDelist).map((adapter) => adapter.name));
    const succeededSources = Object.keys(fetchedBySource).filter((source) => !(source in unhealthySources) && !keepsRows.has(source));

    // Storing goes in batches of short transactions, so the serving process, which
    // shares the file, never waits on one long write. A new listing has no event
    // until dedupe links it, so a run that dies between batches shows nothing
    // half-done. Reconciling, which is the only step that can delist, runs with
    // dedupe in one last transaction once every batch is stored; a failed run
    // never reaches it.
    const { created, updated } = storeListings(db, fetchedBySource, runId, now);
    // Each transaction takes the write lock before it reads. SQLite fails one at once that read first and then found that another process
    // had written since; the busy timeout does not cover that.
    const delisted = db
      .transaction(() => {
        const delistedCount = reconcileStale(db, runId, now, succeededSources);
        resolveEvents(db, now);
        return delistedCount;
      })
      .immediate();
    db.transaction(() => pruneOldRawPayloads(db, now)).immediate();

    const state = Object.keys(sourceErrors).length > 0 && Object.keys(fetchedBySource).length === 0 ? "failed" : "success";
    db.prepare(
      `UPDATE sync_run SET finished_at = ?, state = ?, listings_fetched = ?,
       listings_created = ?, listings_updated = ?, listings_delisted = ?, error = ? WHERE id = ?`,
    ).run(
      now().toISOString(),
      state,
      fetched,
      created,
      updated,
      delisted,
      Object.keys({ ...sourceErrors, ...unhealthySources }).length ? JSON.stringify({ ...sourceErrors, ...unhealthySources }) : null,
      runId,
    );

    return { runId, state, fetched, created, updated, delisted, sourceErrors, unhealthySources };
  } catch (error) {
    failRun(db, runId, String(error), now());
    throw error;
  }
}

/** Closes a run that did not finish. Left `running`, it would keep the admin from starting another for ABANDONED_RUN_HOURS. */
export function failRun(db: Database, runId: string, reason: string, at: Date): void {
  db.prepare("UPDATE sync_run SET finished_at = ?, state = 'failed', error = ? WHERE id = ? AND state = 'running'").run(
    at.toISOString(),
    reason,
    runId,
  );
}

/** Two of the four syncs a day, and an hour for the second to end. */
const STALE_AFTER_HOURS = 13;

/**
 * The sources that worked once and have not for `STALE_AFTER_HOURS`, with the hours since. It does not matter why: the site changed, it
 * blocks us, the run was killed, or the timer is off. A source that is disabled, runs only when named, or never worked is left out.
 */
export function staleSources(db: Database, now: Date): { source: string; hours: number }[] {
  // Newest first on idx_sync_run_source_health, so it reads one row and not every run there ever was.
  const newestOk = db.query(
    `SELECT r.finished_at AS at FROM source s JOIN sync_run_source o ON o.source = s.key JOIN sync_run r ON r.id = o.sync_run_id
     WHERE s.key = ? AND s.is_enabled = 1 AND o.outcome = 'ok' AND r.state = 'success' ORDER BY o.rowid DESC LIMIT 1`,
  );
  return selectAdapters(SOURCE_ADAPTERS).flatMap(({ name }) => {
    const row = newestOk.get(name) as { at: string } | null;
    const hours = row === null ? 0 : (now.getTime() - Date.parse(row.at)) / 3_600_000;
    return hours > STALE_AFTER_HOURS ? [{ source: name, hours: Math.floor(hours) }] : [];
  });
}

/** Live registry fetch, unless a test injected a bypass. Every sync run covers every source in one pass. */
async function gatherFetchedBySource(
  options: SyncOptions,
  registry: SourceAdapter[],
  runId: string,
  disabled: Set<string>,
): Promise<{ fetchedBySource: Record<string, FetchedItem[]>; sourceErrors: Record<string, string> }> {
  if (options.fetchedBySource) {
    const allowed = Object.entries(options.fetchedBySource).filter(([source]) => !disabled.has(source));
    return { fetchedBySource: Object.fromEntries(allowed), sourceErrors: {} };
  }
  const adapters = selectAdapters(registry, options.sources).filter((adapter) => !disabled.has(adapter.name));
  const fetchedBySource: Record<string, FetchedItem[]> = {};
  const sourceErrors: Record<string, string> = {};

  for (const adapter of adapters) {
    try {
      fetchedBySource[adapter.name] = await adapter.fetch({
        fetchImpl: adapter.ownLimits ? options.fetchImpl : limitedFetch(options.fetchImpl ?? fetch, options.limits ?? SOURCE_LIMITS),
        sleepMs: options.sleepMs,
        now: options.now,
        runId,
        dataDir: options.dataDir,
      });
    } catch (error) {
      sourceErrors[adapter.name] = String(error);
      console.error(`Source ${adapter.name} failed; continuing with other sources:`, error);
    }
  }
  return { fetchedBySource, sourceErrors };
}

/**
 * Records what each source produced this run and judges it against its own
 * recent history. Returns the sources that look degraded, keyed to the reason.
 *
 * A source that threw is recorded as failed and is not health-checked; the
 * throw already excluded it from reconciliation. A source that returned rows
 * without throwing is the case this exists for.
 */
function assessSourceHealth(
  db: Database,
  runId: string,
  fetchedBySource: Record<string, FetchedItem[]>,
  sourceErrors: Record<string, string>,
  disabled: Set<string>,
): Record<string, string> {
  const recentHealthy = db.prepare(
    `SELECT occurrences FROM sync_run_source
     WHERE source = ? AND outcome = 'ok'
     ORDER BY rowid DESC LIMIT ?`,
  );
  const recentOutput = db.prepare(
    `SELECT occurrences FROM sync_run_source
     WHERE source = ? AND outcome IN ('ok', 'unhealthy') AND occurrences > 0
     ORDER BY rowid DESC LIMIT ?`,
  );
  const counts = (rows: unknown[]) => (rows as { occurrences: number }[]).map((row) => row.occurrences);
  const record = db.prepare(
    `INSERT INTO sync_run_source (sync_run_id, source, outcome, items_fetched, occurrences, missing_venue, error)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  const unhealthy: Record<string, string> = {};

  for (const [source, error] of Object.entries(sourceErrors)) {
    record.run(runId, source, "failed", 0, 0, 0, error);
  }
  for (const source of disabled) record.run(runId, source, "skipped", 0, 0, 0, "source is disabled");

  for (const [source, items] of Object.entries(fetchedBySource)) {
    const occurrences = items.reduce((sum, item) => sum + item.occurrences.length, 0);
    const missingVenue = items.reduce(
      (sum, item) => sum + item.occurrences.filter((occurrence) => !occurrence.venueName?.trim()).length,
      0,
    );
    const verdict = checkSourceHealth(
      occurrences,
      counts(recentHealthy.all(source, HEALTH_HISTORY_RUNS)),
      counts(recentOutput.all(source, HEALTH_NEW_LEVEL_RUNS)),
    );
    if (!verdict.healthy && verdict.reason) {
      unhealthy[source] = verdict.reason;
      console.error(`Source ${source} looks degraded; keeping its rows but not reconciling: ${verdict.reason}`);
    }
    record.run(runId, source, verdict.healthy ? "ok" : "unhealthy", items.length, occurrences, missingVenue, verdict.reason);
  }

  return unhealthy;
}

/**
 * The source row for each key, created on first sight for a key the seed does not know (a new adapter or a test's), and the keys
 * whose source is disabled. A disabled source is never fetched and never stored.
 */
function disabledSources(db: Database, keys: string[]): Set<string> {
  // shortcut: an unseeded key is taken as an allowed scrape; seed it in SEEDED_SOURCES (ingestion/schema.ts) to decide its terms.
  const ensure = db.prepare(
    "INSERT INTO source (id, key, kind, terms_state, is_enabled) VALUES (?, ?, 'scrape', 'allowed', 1) ON CONFLICT(key) DO NOTHING",
  );
  const enabled = db.prepare("SELECT is_enabled FROM source WHERE key = ?");
  const disabled = new Set<string>();
  for (const key of keys) {
    ensure.run(ulid(), key);
    if ((enabled.get(key) as { is_enabled: number }).is_enabled === 0) disabled.add(key);
  }
  return disabled;
}

/**
 * Whether a title has a letter or a digit of any script. One without (it was only a phone number, or an emoji) gives a card, a page and
 * a notice no name, so its listing is held, whatever the source.
 */
const hasWords = (title: string): boolean => /[\p{L}\p{N}]/u.test(decodeEntities(title));

/** A source's words as people read them. Decoded here, once for every source, so a new one cannot forget. */
function withPlainText(sent: Occurrence): Occurrence {
  return {
    ...sent,
    title: decodeEntities(sent.title),
    description: sent.description && decodeEntities(sent.description),
    venueName: sent.venueName && decodeEntities(sent.venueName),
    address: sent.address && decodeEntities(sent.address),
    organiser: sent.organiser && decodeEntities(sent.organiser),
    tickets: sent.tickets?.map((ticket) => ({ ...ticket, name: decodeEntities(ticket.name) })) ?? sent.tickets,
  };
}

/**
 * Upserts one listing per occurrence. A new listing has no event yet; only dedupe links it, so a run that dies between batches
 * shows nothing half-done. A listing seen again keeps its event and comes back to active.
 *
 * Where the slot id is only the day of the start, a move to another day would read as a new listing and the event people plan to go to
 * would vanish. So when a record has one date in this run and had one other date still to come, the listing moves to the new slot. A
 * source's own slot ids, and records with several dates, are left alone: there another slot is another occasion.
 */
function storeListings(
  db: Database,
  fetchedBySource: Record<string, FetchedItem[]>,
  runId: string,
  now: () => Date,
): { created: number; updated: number } {
  const insertRawPayload = db.prepare(
    "INSERT INTO raw_payload (id, sync_run_id, source, source_event_id, fetched_at, body, content_hash) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  const latestPayloadHash = db.prepare(
    "SELECT content_hash FROM raw_payload WHERE source = ? AND source_event_id = ? ORDER BY fetched_at DESC, id DESC LIMIT 1",
  );
  const sourceId = db.prepare("SELECT id FROM source WHERE key = ?");
  const findExisting = db.prepare("SELECT id, src_tickets FROM listing WHERE source_id = ? AND src_event_id = ? AND src_slot_id = ?");
  const upcomingSlots = db.prepare(
    "SELECT id FROM listing WHERE source_id = ? AND src_event_id = ? AND state = 'active' AND src_starts_at > ? LIMIT 2",
  );
  const moveSlot = db.prepare("UPDATE listing SET src_slot_id = ? WHERE id = ?");
  const upsertListing = db.prepare(`
    INSERT INTO listing (
      id, source_id, src_event_id, src_slot_id, src_slug, src_title, src_description, src_starts_at, src_ends_at, src_time_kind,
      src_venue_name, src_address, src_lat, src_lng, src_categories, src_tags, src_price_min, src_is_free, src_tickets, src_url, src_image_url,
      src_organiser, venue_id, category, area, content_hash, state, missed_runs, first_seen_at, last_seen_at, last_seen_run_id,
      updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?, ?, ?
    )
    ON CONFLICT(source_id, src_event_id, src_slot_id) DO UPDATE SET
      src_slug = excluded.src_slug,
      src_title = excluded.src_title,
      src_description = excluded.src_description,
      src_starts_at = excluded.src_starts_at,
      src_ends_at = excluded.src_ends_at,
      src_time_kind = excluded.src_time_kind,
      src_venue_name = excluded.src_venue_name,
      src_address = excluded.src_address,
      src_lat = excluded.src_lat,
      src_lng = excluded.src_lng,
      src_categories = excluded.src_categories,
      src_tags = excluded.src_tags,
      src_price_min = excluded.src_price_min,
      src_is_free = excluded.src_is_free,
      src_tickets = excluded.src_tickets,
      src_url = excluded.src_url,
      src_image_url = excluded.src_image_url,
      src_organiser = excluded.src_organiser,
      venue_id = excluded.venue_id,
      category = excluded.category,
      area = excluded.area,
      content_hash = excluded.content_hash,
      state = 'active',
      missed_runs = 0,
      last_seen_at = excluded.last_seen_at,
      last_seen_run_id = excluded.last_seen_run_id,
      updated_at = CASE WHEN listing.content_hash = excluded.content_hash
                        THEN listing.updated_at ELSE excluded.updated_at END
  `);

  let created = 0;
  let updated = 0;

  const storeItem = (source: string, item: FetchedItem) => {
    const nowIso = now().toISOString();
    const body = JSON.stringify(item.raw);
    const contentHash = createHash("sha256").update(body).digest("hex");
    // Most sources republish an unchanged record every run. Archiving a byte
    // identical copy each time is what makes raw_payload grow without saying
    // anything new, so only a changed payload is stored.
    const archived = latestPayloadHash.get(source, item.id) as { content_hash: string } | null | undefined;
    if (archived?.content_hash !== contentHash) {
      insertRawPayload.run(randomUUID(), runId, source, item.id, nowIso, body, contentHash);
    }
    // disabledSources made the row for every key this run stores.
    const { id: sourceRowId } = sourceId.get(source) as { id: string };

    for (const sent of item.occurrences) {
      const occurrence = withPlainText(sent);
      const find = () =>
        findExisting.get(sourceRowId, occurrence.sourceEventId, occurrence.sourceSlotId) as { id: string; src_tickets: string } | null;
      let existing = find();
      if (existing === null && item.occurrences.length === 1 && DAY_SLOT.test(occurrence.sourceSlotId)) {
        const before = upcomingSlots.all(sourceRowId, occurrence.sourceEventId, nowIso) as { id: string }[];
        if (before.length === 1) {
          moveSlot.run(occurrence.sourceSlotId, before[0]!.id); // length is 1
          existing = find();
        }
      }

      const inferredArea = inferArea(occurrence.venueName, occurrence.address);
      const venueId = resolveVenueId(db, {
        name: occurrence.venueName,
        address: occurrence.address,
        area: inferredArea,
        latitude: occurrence.latitude,
        longitude: occurrence.longitude,
        nowIso,
      });
      // The venue may know the area when the listing's own text did not.
      const area = inferredArea !== "other" ? inferredArea : (venueArea(db, venueId) ?? "other");
      const kind = classify(occurrence.categories, occurrence.title, occurrence.tags, occurrence.venueName);
      upsertListing.run(
        existing?.id ?? ulid(now()),
        sourceRowId,
        occurrence.sourceEventId,
        occurrence.sourceSlotId,
        occurrence.slug,
        occurrence.title,
        occurrence.description,
        occurrence.startsAt,
        occurrence.endsAt,
        occurrence.timeKind,
        occurrence.venueName,
        occurrence.address,
        occurrence.latitude,
        occurrence.longitude,
        JSON.stringify(occurrence.categories),
        JSON.stringify(occurrence.tags),
        occurrence.priceMin,
        occurrence.isFree ? 1 : 0,
        // Not read this time says nothing about them. Dropping them would show the lowest price as everyone's until the next run.
        occurrence.tickets === null ? (existing?.src_tickets ?? "[]") : JSON.stringify(occurrence.tickets ?? []),
        occurrence.sourceUrl,
        occurrence.imageUrl ?? null,
        occurrence.organiser ?? null,
        venueId,
        kind === "other" ? (occurrence.fallbackKind ?? kind) : kind,
        area,
        contentHash,
        nowIso,
        nowIso,
        runId,
        nowIso,
      );

      if (existing) updated += 1;
      else created += 1;
    }
  };

  const all = Object.entries(fetchedBySource).flatMap(([source, items]) => items.map((item) => [source, item] as const));
  for (let start = 0; start < all.length; start += STORE_BATCH_ITEMS) {
    db.transaction(() => {
      for (const [source, item] of all.slice(start, start + STORE_BATCH_ITEMS)) storeItem(source, item);
    }).immediate();
  }

  return { created, updated };
}

/**
 * Listings not seen in this run get one strike; a second consecutive miss delists them. Never deleted. A listing whose event has
 * started gets none: sources drop what is over, so a miss then says nothing, and the event's page, reviews and host need it.
 * Nor does one whose event was called off: its page needs the listing, and sources drop what is off.
 * Only sources that succeeded this run are reconciled, so a dead adapter cannot delist its peers.
 */
function reconcileStale(db: Database, runId: string, now: () => Date, succeededSources: string[]): number {
  if (succeededSources.length === 0) return 0;
  const nowIso = now().toISOString();
  const placeholders = succeededSources.map(() => "?").join(", ");
  const stale = db
    .prepare(
      `SELECT l.id, l.missed_runs FROM listing l JOIN source s ON s.id = l.source_id
       WHERE l.state = 'active' AND l.last_seen_run_id != ? AND l.src_starts_at > ? AND s.key IN (${placeholders})
         AND NOT EXISTS (SELECT 1 FROM event e WHERE e.id = l.event_id AND e.state = 'cancelled')`,
    )
    .all(runId, nowIso, ...succeededSources) as { id: string; missed_runs: number }[];

  const bump = db.prepare("UPDATE listing SET missed_runs = missed_runs + 1, updated_at = ? WHERE id = ?");
  const delist = db.prepare("UPDATE listing SET state = 'delisted', is_primary = 0, updated_at = ? WHERE id = ?");

  let delisted = 0;
  for (const row of stale) {
    if (row.missed_runs + 1 >= MISSED_RUNS_BEFORE_DELIST) {
      delist.run(nowIso, row.id);
      delisted += 1;
    } else {
      bump.run(nowIso, row.id);
    }
  }
  return delisted;
}

/** What a listing says about paying, its page and its picture. An event takes all of it from one listing, which may not be its primary. */
interface Offer {
  src_tickets: string;
  src_price_min: number | null;
  src_is_free: number;
  src_url: string;
  src_image_url: string | null;
}

/**
 * The live listings a run resolves: all but those of events that started and ended before ?1, which keep their event and primary, so
 * the pass does not grow with every event there ever was. An event's listings are taken together or not at all. They are taken again
 * when one moves to a new date, when the event is delisted (its source was off and is on again) and when its primary's source is off.
 */
const TO_RESOLVE_SQL = `${LIVE_LISTING_SQL} AND (l.event_id IS NULL OR l.event_id IN (
  SELECT id FROM event WHERE state NOT IN ('active', 'cancelled') OR starts_at >= ?1 OR ends_at >= ?1
  UNION SELECT event_id FROM listing WHERE src_starts_at >= ?1 OR src_ends_at >= ?1
    OR (is_primary = 1 AND source_id IN (SELECT id FROM source WHERE is_enabled = 0))))`;

/**
 * Resolves the live listings (`TO_RESOLVE_SQL`) to events. Fuzzy dedupe groups the listings that are the same occurrence; each group
 * keeps the event its primary listing already had (or any member's, or a new one), so an event's id survives re-ranking, and the
 * primary listing's claims refresh the event. An event left with no live listing is delisted; a failed or unhealthy source's
 * listings were not reconciled, so they still count and their events stay. An event the operator called off keeps its state and its
 * facts until they undo it, and every listing of it stays with it, so no other source brings it back as a new event. Once its day is
 * over, a listing that shows a later date is about that date, and gets an event of its own. An event that lost its last listing to
 * another event keeps a pointer to it (`merged_into`), so the plans people had for it can follow.
 */
function resolveEvents(db: Database, now: () => Date): void {
  const nowIso = now().toISOString();
  const cutoff = new Date(now().getTime() - DAY_MS).toISOString();
  const rows = db
    .prepare(
      `SELECT l.id, s.key AS source, l.src_event_id AS sourceEventId, l.src_title AS title, l.src_venue_name AS venueName,
              l.src_starts_at AS startsAt, l.src_time_kind AS timeKind, l.first_seen_at AS firstSeenAt, l.event_id AS eventId
       FROM listing l JOIN source s ON s.id = l.source_id WHERE ${TO_RESOLVE_SQL}`,
    )
    .all(cutoff) as (ListingRow & { eventId: string | null })[];
  const calledOff = new Map(
    (
      db.query("SELECT id, starts_at, ends_at FROM event WHERE state = 'cancelled'").all() as {
        id: string;
        starts_at: string;
        ends_at: string | null;
      }[]
    )
      // Its day, or its end when that is later.
      .map((row) => [row.id, [nextIstMidnight(new Date(row.starts_at)), row.ends_at ?? ""].sort()[1]!] as const),
  );
  const movedOn = (row: { eventId: string | null; startsAt: string }) => {
    const over = row.eventId === null ? undefined : calledOff.get(row.eventId);
    return over !== undefined && over <= nowIso && row.startsAt >= over;
  };
  const eventOf = new Map(rows.map((row) => [row.id, movedOn(row) ? null : row.eventId]));

  const insertEvent = db.prepare(
    `INSERT INTO event (id, title, starts_at, time_kind, category, area, is_free, origin, state, created_at, updated_at)
     SELECT ?, src_title, src_starts_at, src_time_kind, category, area, src_is_free, 'source', 'active', ?, ? FROM listing WHERE id = ?`,
  );
  // The event shows its primary listing, with the tickets, the price eventPrice makes of them, the cover and the page of the offer chosen below (?4 to ?6, ?8, ?9). updated_at moves only when something the event holds changed.
  // ?7 is 0 when the event moved: the operator's line on how to find the host is wrong there, so it goes.
  const refreshEvent = db.prepare(
    `UPDATE event SET (title, description, starts_at, time_kind, ends_at, venue_id, category, area, tickets, price_min, is_free,
                       booking_url, image_url, state, merged_into, updated_at) =
       (SELECT src_title, src_description, src_starts_at, src_time_kind, src_ends_at, venue_id, category, area, ?6, ?4,
               ?5, ?9, ?8, 'active', NULL, ?1 FROM listing WHERE id = ?2),
       find_us = CASE WHEN ?7 THEN find_us END
     WHERE id = ?3 AND EXISTS (
       SELECT 1 FROM listing l WHERE l.id = ?2 AND (
         event.title IS NOT l.src_title OR event.description IS NOT l.src_description OR event.starts_at IS NOT l.src_starts_at
         OR event.time_kind IS NOT l.src_time_kind OR event.ends_at IS NOT l.src_ends_at OR event.venue_id IS NOT l.venue_id
         OR event.category IS NOT l.category OR event.area IS NOT l.area OR event.price_min IS NOT ?4
         OR event.is_free IS NOT ?5 OR event.tickets IS NOT ?6 OR event.booking_url IS NOT ?9 OR event.image_url IS NOT ?8
         OR event.state != 'active'))`,
  );
  // Another source can spell the venue another way, which is another venue row and the same place.
  const venues = db.prepare(
    "SELECT e.venue_id AS held, l.venue_id AS next FROM event e JOIN listing l ON l.id = ? WHERE e.id = ? AND e.find_us IS NOT NULL",
  );
  const keepsLine = (primaryId: string, eventId: string) => {
    const row = venues.get(primaryId, eventId) as { held: string | null; next: string | null } | null;
    return row === null || sameDoor(readPlace(db, row.held), readPlace(db, row.next));
  };
  // The host is decided once: an event that has one keeps it, so an operator's choice is never undone by a later run. The primary
  // listing's name wins; when it names none (AllEvents often cannot say who runs an event), another live listing's does.
  const hostless = db.prepare(
    `SELECT l.src_organiser AS name FROM event e JOIN listing l ON l.event_id = e.id JOIN source s ON s.id = l.source_id
     WHERE e.id = ? AND e.organiser_id IS NULL AND l.src_organiser IS NOT NULL AND ${LIVE_LISTING_SQL}
     ORDER BY l.is_primary DESC, l.id LIMIT 1`,
  );
  const setOrganiser = db.prepare("UPDATE event SET organiser_id = ?, updated_at = ? WHERE id = ? AND organiser_id IS NULL");
  const clearPrimary = db.prepare("UPDATE listing SET is_primary = 0 WHERE event_id = ? AND is_primary = 1");
  const primaryClaims = db.prepare("SELECT src_title, src_categories, src_tags FROM listing WHERE id = ?");
  const offerOf = db.prepare("SELECT src_tickets, src_price_min, src_is_free, src_url, src_image_url FROM listing WHERE id = ?");
  const writeTags = eventTagWriter(db);
  const link = db.prepare("UPDATE listing SET event_id = ?, is_primary = ? WHERE id = ?");

  // Primaries are chosen afresh each run, so clear them all before linking, or the one-primary index would trip mid-way.
  db.prepare(
    `UPDATE listing SET is_primary = 0 WHERE is_primary = 1 AND id IN (
       SELECT l.id FROM listing l JOIN source s ON s.id = l.source_id WHERE ${TO_RESOLVE_SQL})`,
  ).run(cutoff);

  const claimed = new Set<string>();
  const absorbed = new Map<string, string>();
  for (const [primaryId, memberIds] of groupDuplicates(rows)) {
    const candidates = [primaryId, ...memberIds].map((id) => eventOf.get(id) ?? null);
    let eventId =
      candidates.find((id): id is string => id !== null && calledOff.has(id)) ??
      candidates.find((id): id is string => id !== null && !claimed.has(id));
    if (!eventId) {
      eventId = ulid(now());
      insertEvent.run(eventId, nowIso, nowIso, primaryId);
    }
    claimed.add(eventId);
    for (const id of candidates) if (id !== null && id !== eventId) absorbed.set(id, eventId);
    clearPrimary.run(eventId);
    for (const memberId of memberIds) link.run(eventId, memberId === primaryId ? 1 : 0, memberId);
    if (calledOff.has(eventId)) continue;
    const primary = primaryClaims.get(primaryId) as Record<"src_title" | "src_categories" | "src_tags", string>;
    // One listing says what it costs, and the event takes its tickets, price, page and picture together: Book opens the page that sells
    // at the price shown, and the credit names the site the picture is from. A primary with no tickets, or no price either (a venue's
    // own programme), leaves it to another live listing. Only a real amount is borrowed: Communitie says free when it gives no price.
    const offers = memberIds.map((id) => offerOf.get(id) as Offer);
    const own = offers[0]!; // a group starts with its primary
    const offer =
      offers.find(({ src_tickets }) => src_tickets !== "[]") ??
      (own.src_price_min === null && own.src_is_free === 0 ? offers.find(({ src_price_min }) => src_price_min !== null) : own) ??
      own;
    const { priceMin, isFree } = eventPrice(JSON.parse(offer.src_tickets), {
      priceMin: offer.src_price_min,
      isFree: offer.src_is_free === 1,
    });
    refreshEvent.run(
      nowIso,
      primaryId,
      eventId,
      priceMin,
      isFree ? 1 : 0,
      offer.src_tickets,
      keepsLine(primaryId, eventId) ? 1 : 0,
      offer.src_image_url,
      offer.src_url,
    );
    // Tags follow the primary listing, decided here like category and never re-derived when serving.
    writeTags(eventId, JSON.parse(primary.src_categories), primary.src_title, JSON.parse(primary.src_tags));
  }
  db.prepare(
    `UPDATE event SET state = 'delisted', updated_at = ?
     WHERE state = 'active' AND origin = 'source' AND NOT EXISTS (
       SELECT 1 FROM listing l JOIN source s ON s.id = l.source_id WHERE l.event_id = event.id AND ${LIVE_LISTING_SQL})`,
  ).run(nowIso);

  // One that another group kept is active, so only an event with nothing left is marked. The survivor is never merged itself: an older
  // pointer at an event that merged in this run is moved along.
  const setMerged = db.prepare("UPDATE event SET merged_into = ?, updated_at = ? WHERE id = ? AND state = 'delisted'");
  // The operator's work on the event that goes. What the other one has stays; an empty field is filled. A series belongs to one host.
  const carry = db.prepare(
    `UPDATE event SET organiser_id = COALESCE(event.organiser_id, gone.organiser_id),
       series_id = COALESCE(event.series_id,
         CASE WHEN COALESCE(event.organiser_id, gone.organiser_id) = gone.organiser_id THEN gone.series_id END),
       newcomer_note = COALESCE(event.newcomer_note, gone.newcomer_note),
       find_us = COALESCE(event.find_us, CASE WHEN ?3 THEN gone.find_us END), updated_at = ?4
     FROM event gone WHERE event.id = ?1 AND gone.id = ?2
       AND (gone.organiser_id IS NOT NULL OR gone.newcomer_note IS NOT NULL OR gone.find_us IS NOT NULL)`,
  );
  const venueOf = db.prepare("SELECT venue_id AS id FROM event WHERE id = ?");
  const placeOf = (id: string) => readPlace(db, (venueOf.get(id) as { id: string | null }).id);
  for (const [from, into] of absorbed) {
    if (setMerged.run(into, nowIso, from).changes > 0) carry.run(into, from, sameDoor(placeOf(from), placeOf(into)) ? 1 : 0, nowIso);
  }
  if (absorbed.size > 0) {
    db.exec(`UPDATE event SET merged_into = (SELECT n.merged_into FROM event n WHERE n.id = event.merged_into)
             WHERE merged_into IN (SELECT id FROM event WHERE merged_into IS NOT NULL)`);
  }

  // Only once every listing is linked: until then a listing of a later group can still point at an event it is leaving, and the
  // host is never changed again. And after the merges, whose events can bring the host the operator chose.
  for (const eventId of claimed) {
    const host = hostless.get(eventId) as { name: string } | null;
    const organiserId = host ? resolveOrganiserId(db, host.name, nowIso) : null;
    if (organiserId) setOrganiser.run(organiserId, nowIso, eventId);
  }
}

/**
 * Drops payloads past the retention window, except the newest one for each
 * record. Now that an unchanged payload is not re-archived, a stable record's
 * only copy would otherwise age out and leave nothing to replay.
 */
function pruneOldRawPayloads(db: Database, now: () => Date): void {
  const cutoff = new Date(now().getTime() - RAW_PAYLOAD_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `DELETE FROM raw_payload
     WHERE fetched_at < ?
       AND id NOT IN (SELECT id FROM raw_payload GROUP BY source, source_event_id HAVING fetched_at = MAX(fetched_at))`,
  ).run(cutoff);
}

/** Named sources run whether or not they are opt-in; with no names, every source except the opt-in ones runs. */
export function selectAdapters(adapters: SourceAdapter[], names?: string[]): SourceAdapter[] {
  if (!names) return adapters.filter((adapter) => !adapter.optIn);
  const wanted = new Set(names);
  return adapters.filter((adapter) => wanted.has(adapter.name));
}
