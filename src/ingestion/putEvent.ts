import type { Database } from "bun:sqlite";
import { resolveOrganiserId } from "../catalog/organiser.js";
import { eventTagWriter } from "../catalog/tag.js";
import { ulid } from "../utils/ulid.js";

/** The run every directly placed listing names as last seen, so the listing's foreign key holds without a real sync. */
export const DIRECT_RUN_ID = "00000000-0000-4000-8000-0000000000d1";

export interface PutEvent {
  /** The event id. Placing the same id again updates the event and its listing. */
  id: string;
  /** A source key from the source table. Default communitie. */
  source?: string;
  sourceEventId?: string;
  /** The source's slot id. Default '0'; two dates of one source record differ here. */
  slotId?: string;
  title: string;
  startsAt: string;
  timeKind?: "timed" | "date-only";
  endsAt?: string | null;
  venueId: string | null;
  venueName?: string | null;
  category?: string;
  area?: string;
  priceMin?: number | null;
  isFree?: boolean;
  url?: string;
  slug?: string | null;
  imageUrl?: string | null;
  organiser?: string | null;
  categories?: string[];
  state?: "active" | "delisted";
  /** The instant written to every stamp. */
  at: string;
}

/**
 * Writes an event, its one primary listing and its tags (derived from the title and categories, as sync does) directly, without fetching or dedupe: for the staging seed, the e2e fixture
 * server and tests that need exact rows. Sync never calls it.
 */
export function putEvent(db: Database, event: PutEvent): string {
  const source = event.source ?? "communitie";
  const { id: sourceId } = db.query("SELECT id FROM source WHERE key = ?").get(source) as { id: string };
  const url = event.url ?? `https://example.test/${event.id}`;
  const state = event.state ?? "active";
  db.query("INSERT INTO sync_run (id, started_at, finished_at, state) VALUES (?1, ?2, ?2, 'success') ON CONFLICT(id) DO NOTHING").run(
    DIRECT_RUN_ID,
    event.at,
  );
  db.query(
    `INSERT INTO event (id, title, starts_at, time_kind, ends_at, venue_id, category, area, price_min, is_free, booking_url, image_url,
       origin, state, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'source', ?13, ?14, ?14)
     ON CONFLICT(id) DO UPDATE SET title = ?2, starts_at = ?3, time_kind = ?4, ends_at = ?5, venue_id = ?6, category = ?7, area = ?8,
       price_min = ?9, is_free = ?10, booking_url = ?11, image_url = ?12, state = ?13, updated_at = ?14`,
  ).run(
    event.id,
    event.title,
    event.startsAt,
    event.timeKind ?? "timed",
    event.endsAt ?? null,
    event.venueId,
    event.category ?? "other",
    event.area ?? "other",
    event.priceMin ?? null,
    event.isFree ? 1 : 0,
    url,
    event.imageUrl ?? null,
    state,
    event.at,
  );
  db.query(
    `INSERT INTO listing (id, source_id, src_event_id, src_slot_id, event_id, is_primary, state, src_slug, src_title, src_starts_at,
       src_time_kind, src_ends_at, src_venue_name, src_categories, src_price_min, src_is_free, src_url, src_image_url, src_organiser,
       venue_id, category, area, content_hash, first_seen_at, last_seen_at, last_seen_run_id, updated_at)
     VALUES (?1, ?2, ?3, ?23, ?4, 1, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, 'direct', ?21, ?21, ?22, ?21)
     ON CONFLICT(source_id, src_event_id, src_slot_id) DO UPDATE SET event_id = ?4, is_primary = 1, state = ?5, src_slug = ?6,
       src_title = ?7, src_starts_at = ?8, src_time_kind = ?9, src_ends_at = ?10, src_venue_name = ?11, src_categories = ?12,
       src_price_min = ?13, src_is_free = ?14, src_url = ?15, src_image_url = ?16, src_organiser = ?17, venue_id = ?18,
       category = ?19, area = ?20, last_seen_at = ?21, updated_at = ?21`,
  ).run(
    ulid(new Date(event.at)),
    sourceId,
    event.sourceEventId ?? event.id,
    event.id,
    state,
    event.slug ?? null,
    event.title,
    event.startsAt,
    event.timeKind ?? "timed",
    event.endsAt ?? null,
    event.venueName ?? null,
    JSON.stringify(event.categories ?? []),
    event.priceMin ?? null,
    event.isFree ? 1 : 0,
    url,
    event.imageUrl ?? null,
    event.organiser ?? null,
    event.venueId,
    event.category ?? "other",
    event.area ?? "other",
    event.at,
    DIRECT_RUN_ID,
    event.slotId ?? "0",
  );
  eventTagWriter(db)(event.id, event.categories ?? [], event.title, []);
  // As sync does: the host is mapped once, and an event that has one keeps it.
  const organiserId = resolveOrganiserId(db, event.organiser, event.at);
  if (organiserId) db.query("UPDATE event SET organiser_id = ? WHERE id = ? AND organiser_id IS NULL").run(organiserId, event.id);
  return event.id;
}
