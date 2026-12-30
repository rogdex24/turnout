import type { Database } from "bun:sqlite";
import { hostApp } from "@turnout/contract/hostLink";
import { AREAS } from "../catalog/area.js";
import { isCategory } from "../catalog/category.js";
import { LIVE_LISTING_SQL, MANUAL_SOURCE, mergedInto } from "../catalog/listability.js";
import { findUsFreshSince } from "../catalog/organiser.js";
import { readPlace, sameDoor } from "../catalog/place.js";
import { WELCOMING_HOSTS_SQL } from "../catalog/reviews.js";
import { findTag, TAG_FACETS, TAGS, tagId } from "../catalog/tagVocabulary.js";
import { haversineKm } from "../utils/geo.js";
import { endOfDayIst, istCalendarDate, startOfDayIst, tonightBoundsIst } from "../utils/time.js";
import { PublicInputError } from "./input.js";
import type { EventCard, EventCursor, FacetCounts, ListingFilters, NewcomerDetails, NowFn, OrganiserPageRow } from "./types.js";

// latitude and longitude are the venue's point, and only when it is exact: a listing's own coordinates are a claim, and an
// area centre is not a place to give as a location or to measure "near me" from.
const selectEvents = (view: "listable_event" | "gone_event") => `SELECT id, source_event_id AS sourceEventId,
              id AS publicId,
              title, time_kind AS timeKind, starts_at AS startsAt, ends_at AS endsAt, venue_name AS venueName, address,
              area,
              (SELECT v.lat FROM venue v WHERE v.id = ${view}.venue_id AND v.geocode_state IN ('resolved', 'manual')) AS latitude,
              (SELECT v.lng FROM venue v WHERE v.id = ${view}.venue_id AND v.geocode_state IN ('resolved', 'manual')) AS longitude,
              categories, category, is_free AS isFree, price_min AS priceMin, tickets, source, link_source AS linkSource,
              booking_url AS sourceUrl, image_url AS imageUrl,
              description, series_id AS seriesId, organiser_id AS organiserId,
              (SELECT o.name FROM organiser o WHERE o.id = ${view}.organiser_id) AS organiserName,
              (SELECT group_concat(t.tag_id) FROM event_tag t WHERE t.event_id = ${view}.id) AS tagIds
       FROM ${view}`;
const EVENT_SELECT = selectEvents("listable_event");

/** An event's tag ids in vocabulary order, from the comma list `EVENT_SELECT` reads. */
export function eventTagIds(row: Pick<EventCard, "tagIds">): string[] {
  if (!row.tagIds) return [];
  const ids = new Set(row.tagIds.split(","));
  return TAG_IDS.filter((id) => ids.has(id));
}

const TAG_IDS = TAGS.map((tag) => tagId(tag.facet, tag.slug));

export function parseCategories(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function readFilters(url: URL): ListingFilters {
  const value = (name: string) => url.searchParams.get(name) || null;
  const number = (name: string): number | null => {
    const raw = value(name);
    if (raw === null) return null;
    const parsed = Number(raw);
    if (!raw.trim() || !Number.isFinite(parsed)) throw new PublicInputError(`invalid ${name}`);
    return parsed;
  };
  const date = (name: string): string | null => {
    const raw = value(name);
    if (raw === null) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || !Number.isFinite(Date.parse(raw)) || new Date(raw).toISOString().slice(0, 10) !== raw) {
      throw new PublicInputError(`invalid ${name}`);
    }
    return raw;
  };
  const filters = emptyFilters();
  filters.area = value("area");
  filters.category = value("category");
  filters.source = value("source");
  filters.from = date("from");
  filters.to = date("to");
  filters.maxPrice = number("max_price");
  filters.lat = number("lat");
  filters.lng = number("lng");
  filters.radiusKm = number("radius_km");
  const sort = value("sort");
  if (sort !== null && sort !== "time") throw new PublicInputError("invalid sort");
  filters.sortByTime = sort === "time";
  filters.organiserId = value("organiser");
  if (filters.organiserId !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(filters.organiserId)) throw new PublicInputError("invalid organiser");
  for (const facet of TAG_FACETS) {
    const slug = value(facet);
    if (slug === null) continue;
    if (!findTag(facet, slug)) throw new PublicInputError(`invalid ${facet}`);
    filters.tags[facet] = slug;
  }
  const newcomer = value("newcomer_friendly");
  if (newcomer !== null && !["1", "0"].includes(newcomer)) throw new PublicInputError("invalid newcomer_friendly");
  filters.newcomerFriendly = newcomer === "1";
  const free = value("free");
  if (free !== null && !["true", "1", "on", "false", "0", "off"].includes(free)) throw new PublicInputError("invalid free");
  filters.free = free === "true" || free === "1" || free === "on";
  // The app still sends `group_eligible=1` (go-together is parked): the value is checked and then ignored, so every event lists.
  const groupEligible = value("group_eligible");
  if (groupEligible !== null && !["1", "0"].includes(groupEligible)) throw new PublicInputError("invalid group_eligible");
  if (filters.area && !(AREAS as readonly string[]).includes(filters.area)) throw new PublicInputError("invalid area");
  if (filters.category && !isCategory(filters.category)) throw new PublicInputError("invalid category");
  if (filters.from && filters.to && filters.from > filters.to) throw new PublicInputError("inverted date range");
  if (filters.maxPrice !== null && filters.maxPrice < 0) throw new PublicInputError("invalid max_price");
  if ((filters.lat === null) !== (filters.lng === null)) throw new PublicInputError("lat and lng must be supplied together");
  if (filters.lat !== null && Math.abs(filters.lat) > 90) throw new PublicInputError("invalid lat");
  if (filters.lng !== null && Math.abs(filters.lng) > 180) throw new PublicInputError("invalid lng");
  if (filters.radiusKm !== null && (filters.lat === null || filters.radiusKm <= 0)) throw new PublicInputError("invalid radius_km");
  return filters;
}

export function emptyFilters(): ListingFilters {
  return {
    area: null,
    category: null,
    source: null,
    free: false,
    from: null,
    to: null,
    fromIso: null,
    toIso: null,
    maxPrice: null,
    lat: null,
    lng: null,
    radiusKm: null,
    venueId: null,
    tags: {},
    organiserId: null,
  };
}

/** The start of an IST day, or of today when that day is gone by: events stay listed once they are over, and no list shows those. */
export function dayFrom(date: string, now: Date): string {
  const today = istCalendarDate(now);
  return startOfDayIst(date > today ? date : today);
}

/** The same filters from this moment on, for a list that shows only what is still to come. Today's events with no time stay in a list by day. */
export function stillToCome(filters: ListingFilters, now: Date): ListingFilters {
  const { from, fromIso } = filters;
  const at = now.toISOString();
  return { ...filters, from: from && from > istCalendarDate(now) ? from : null, fromIso: fromIso && fromIso < at ? at : fromIso };
}

/** The date range a listing covers, from explicit bounds or the default window, which runs from the first day when that is still to come. */
function listingWindow(filters: ListingFilters, now: NowFn, defaultDays: number): { fromIso: string; toIso: string } {
  const start = now();
  const fromIso = filters.fromIso ?? (filters.from ? dayFrom(filters.from, start) : start.toISOString());
  const days = Math.max(defaultDays, 0) * 24 * 60 * 60 * 1000;
  return {
    fromIso,
    toIso:
      filters.toIso ??
      (filters.to ? endOfDayIst(filters.to) : new Date(Math.max(start.getTime(), Date.parse(fromIso)) + days).toISOString()),
  };
}

function queryEvents(
  db: Database,
  filters: ListingFilters,
  now: NowFn,
  limit: number,
  defaultDays: number,
  after: EventCursor | null,
): EventCard[] {
  const { fromIso, toIso } = listingWindow(filters, now, defaultDays);

  const clauses = ["(starts_at >= ? OR (time_kind = 'date-only' AND starts_at >= ?))", "starts_at < ?"];
  const params: (string | number)[] = [fromIso, filters.fromIso ? fromIso : startOfDayIst(istCalendarDate(new Date(fromIso))), toIso];

  if (filters.area) {
    clauses.push("area = ?");
    params.push(filters.area);
  }
  if (filters.category) {
    clauses.push("category = ?");
    params.push(filters.category);
  }
  if (filters.source) {
    clauses.push("source = ?");
    params.push(filters.source);
  }
  if (filters.free) {
    clauses.push("is_free = 1");
  }
  if (filters.maxPrice != null) {
    clauses.push("(is_free = 1 OR (price_min IS NOT NULL AND price_min <= ?))");
    params.push(filters.maxPrice);
  }
  if (filters.venueId) {
    clauses.push("venue_id = ?");
    params.push(filters.venueId);
  }
  for (const facet of TAG_FACETS) {
    const slug = filters.tags[facet];
    if (!slug) continue;
    clauses.push("id IN (SELECT event_id FROM event_tag WHERE tag_id = ?)");
    params.push(tagId(facet, slug));
  }

  if (filters.organiserId) {
    clauses.push("organiser_id = ?");
    params.push(filters.organiserId);
  }
  if (filters.newcomerFriendly) {
    clauses.push(`organiser_id IN (${WELCOMING_HOSTS_SQL})`);
  }
  if (filters.eventIds) {
    clauses.push("id IN (SELECT value FROM json_each(?))");
    params.push(JSON.stringify(filters.eventIds));
  }

  const wantDistance = filters.lat != null && filters.lng != null;
  if (after?.kind === "time") {
    clauses.push("(starts_at > ? OR (starts_at = ? AND id > ?))");
    params.push(after.startsAt, after.startsAt, after.id);
  }
  // Distance ordering must consider every eligible row before trimming a page.
  if (!wantDistance) params.push(limit);
  let rows = db
    .prepare(
      `${EVENT_SELECT}
       WHERE ${clauses.join(" AND ")}
       ORDER BY starts_at ASC, id ASC
       ${wantDistance ? "" : "LIMIT ?"}`,
    )
    .all(...params) as EventCard[];

  if (wantDistance) {
    const lat = filters.lat!;
    const lng = filters.lng!;
    const withDist = rows
      .filter((row) => row.latitude != null && row.longitude != null)
      .map((row) => ({
        row,
        km: haversineKm(lat, lng, row.latitude!, row.longitude!),
      }));
    const filtered = filters.radiusKm != null ? withDist.filter((x) => x.km <= filters.radiusKm!) : withDist;
    // The rows arrive in time order, and a time cursor has already cut them.
    if (!filters.sortByTime) {
      filtered.sort((a, b) => a.km - b.km || a.row.startsAt.localeCompare(b.row.startsAt) || a.row.id.localeCompare(b.row.id));
    }
    const remaining =
      after?.kind === "distance"
        ? filtered.filter(
            ({ row, km }) =>
              km > after.distance ||
              (km === after.distance && (row.startsAt > after.startsAt || (row.startsAt === after.startsAt && row.id > after.id))),
          )
        : filtered;
    rows = remaining.slice(0, limit).map((x) => x.row);
  }

  return rows;
}

export function queryListingEvents(db: Database, filters: ListingFilters, now: NowFn, limit: number, defaultDays: number): EventCard[] {
  return queryEvents(db, filters, now, limit, defaultDays, null);
}

/** How far ahead a search and a host's dates look: everything listed. A source may list this far (`MAX_DAYS_FROM_NOW`, in ingestion). */
export const ALL_DAYS = 400;

/** The API's page. A week ahead by default; a host's (`organiser=`) are all of its dates, as on its page. */
export function queryEventPage(db: Database, filters: ListingFilters, now: NowFn, limit: number, after: EventCursor | null): EventCard[] {
  return queryEvents(db, filters, now, limit, filters.organiserId ? ALL_DAYS : 7, after);
}

/** Whether a page is ordered, and so paged, by distance. */
export const ordersByDistance = (filters: ListingFilters): boolean => filters.lat !== null && !filters.sortByTime;

export function cursorForEvent(row: EventCard, filters: ListingFilters): EventCursor {
  if (ordersByDistance(filters)) {
    return {
      kind: "distance",
      startsAt: row.startsAt,
      id: row.id,
      // readFilters takes lat and lng together, and a row without a point is not in a page ordered by distance.
      distance: haversineKm(filters.lat!, filters.lng!, row.latitude!, row.longitude!),
    };
  }
  return { kind: "time", startsAt: row.startsAt, id: row.id };
}

export function facetCounts(db: Database, filters: ListingFilters, now: NowFn, defaultDays: number): FacetCounts {
  const { fromIso, toIso } = listingWindow(filters, now, defaultDays);
  // A venue is the page, not a filter on it, so its form counts its own events.
  const inWindow = `(starts_at >= ? OR (time_kind = 'date-only' AND starts_at >= ?)) AND starts_at < ?${filters.venueId ? " AND venue_id = ?" : ""}`;
  const windowParams = [fromIso, filters.fromIso ? fromIso : startOfDayIst(istCalendarDate(new Date(fromIso))), toIso];
  if (filters.venueId) windowParams.push(filters.venueId);
  const countBy = (column: "category" | "source" | "area" | "tag_id"): Map<string, number> => {
    // Tags are many per event, so they are counted through event_tag; the other facets are one column of the event.
    const from = column === "tag_id" ? "listable_event JOIN event_tag ON event_tag.event_id = listable_event.id" : "listable_event";
    const rows = db
      .prepare(`SELECT ${column} AS value, COUNT(*) AS n FROM ${from} WHERE ${inWindow} GROUP BY ${column}`)
      .all(...windowParams) as {
      value: string | null;
      n: number;
    }[];
    return new Map(rows.filter((row) => row.value).map((row) => [row.value as string, row.n]));
  };

  const category = countBy("category");
  let total = 0;
  for (const n of category.values()) total += n;
  return { category, source: countBy("source"), area: countBy("area"), tags: countBy("tag_id"), total };
}

/**
 * The listed event with this id or slug. The dates of a weekly event can all have one slug, and stay listed once they are over: the
 * one still to come is meant, or the last one when none is. With two still to come the slug does not say which, so it finds none.
 */
export function loadEligibleEvent(db: Database, publicId: string, now: NowFn): EventCard | null {
  const byId = db.prepare(`${EVENT_SELECT} WHERE id = ?`).get(publicId) as EventCard | null;
  if (byId) return byId;
  const nowIso = now().toISOString();
  const today = startOfDayIst(istCalendarDate(now()));
  const dates = db.prepare(`${EVENT_SELECT} WHERE slug = ? ORDER BY starts_at, id`).all(publicId) as EventCard[];
  const ahead = dates.filter((date) => date.startsAt >= (date.timeKind === "date-only" ? today : nowIso));
  const meant = ahead.length > 0 ? ahead : dates.slice(-1);
  return meant.length === 1 ? meant[0]! : null; // length is 1
}

/** The event with this id or slug that the operator called off. For its own page only: it is in no list. */
export function loadCalledOffEvent(db: Database, publicId: string): EventCard | null {
  const rows = db
    .prepare(`${selectEvents("gone_event")} WHERE state = 'cancelled' AND (id = ?1 OR slug = ?1)`)
    .all(publicId) as EventCard[];
  return rows.length === 1 ? rows[0]! : null; // length is 1
}

/** The id of the event that this one was merged into, or null. Only to a page that is there, so it never leads on. */
export function mergedId(db: Database, publicId: string, now: NowFn): string | null {
  const id = mergedInto(db, publicId);
  if (id === null || !(loadEligibleEvent(db, id, now) ?? loadCalledOffEvent(db, id))) return null;
  return id;
}

/** Booking pages people know by another name than their address. */
const PAGE_NAMES: Readonly<Record<string, string>> = {
  "lu.ma": "luma",
  "luma.com": "luma",
  "forms.gle": "Google Forms",
  "docs.google.com": "Google Forms",
};

/**
 * The name of the site a listing's link opens, for "Book on" and "View on". An event added by hand or found by an agent has no source to
 * name, so it is named by its booking page. One that opens WhatsApp or Instagram has no booking page, and every surface names the app instead (`hostApp`).
 */
export function linkName({ linkSource, sourceUrl }: Pick<EventCard, "linkSource" | "sourceUrl">): string {
  const named = linkSource !== MANUAL_SOURCE && !linkSource.startsWith("agent:");
  if (named || hostApp(sourceUrl) !== null || !URL.canParse(sourceUrl)) return linkSource;
  const domain = new URL(sourceUrl).hostname.replace(/^www\./, "");
  return PAGE_NAMES[domain] ?? domain;
}

/** When a site last printed the event, or null for one only the operator added. */
export function lastChecked(db: Database, eventId: string): string | null {
  const row = db
    .prepare(
      `SELECT MAX(l.last_seen_at) AS at FROM listing l JOIN source s ON s.id = l.source_id
       WHERE l.event_id = ? AND s.key <> ? AND ${LIVE_LISTING_SQL}`,
    )
    .get(eventId, MANUAL_SOURCE) as { at: string | null };
  return row.at;
}

/**
 * The newcomer details for a listed event. The event's note and findUs line override its host's. The host's line is about one venue,
 * so an event somewhere else goes without: no line is better than a landmark that is not there.
 */
export function loadNewcomerDetails(db: Database, eventId: string, now: Date): NewcomerDetails {
  const { eventLine, hostLine, lineVenueId, venueId, ...details } = db
    .prepare(
      `SELECT o.id AS organiserId, o.name AS organiserName, o.slug AS organiserSlug, o.instagram, o.website,
              COALESCE(e.newcomer_note, o.newcomer_note) AS newcomerNote, o.skill_level AS skillLevel,
              o.what_to_bring AS whatToBring, o.typical_size AS typicalSize, COALESCE(o.languages, '[]') AS languages,
              o.food, o.alcohol, o.taking_part AS takingPart,
              e.find_us AS eventLine, CASE WHEN o.find_us_checked_at >= ?2 THEN o.find_us END AS hostLine,
              o.find_us_venue_id AS lineVenueId, e.venue_id AS venueId,
              CASE WHEN s.state = 'active' THEN s.rule_text END AS repeats,
              CASE WHEN s.state = 'active' THEN s.id END AS seriesId
       FROM event e LEFT JOIN organiser o ON o.id = e.organiser_id LEFT JOIN series s ON s.id = e.series_id
       WHERE e.id = ?1`,
    )
    .get(eventId, findUsFreshSince(now)) as Omit<NewcomerDetails, "findUs"> &
    Record<"eventLine" | "hostLine" | "lineVenueId" | "venueId", string | null>;
  const here = hostLine !== null && sameDoor(readPlace(db, lineVenueId), readPlace(db, venueId));
  return { ...details, findUs: eventLine ?? (here ? hostLine : null) };
}

/** What stands under an event: more from its host, or what else is on that evening (or day). */
export interface MoreEvents {
  from: "host" | "evening" | "day";
  rows: EventCard[];
}

/** One date of a series or of a run stands for all of them. */
const runOf = (row: EventCard): string => row.seriesId ?? `${row.source}\u0000${row.sourceEventId}`;

/**
 * Up to three listed events that have not started, for the foot of an event's page: its host's next dates, or else that evening's in the
 * same area or of the same kind, both first. "Other" is no area and no kind to share.
 */
export function loadMoreEvents(db: Database, event: EventCard, now: Date): MoreEvents {
  const next = (where: string, order: string, params: Record<string, string | null>, skip?: string): EventCard[] => {
    const rows = db
      .prepare(
        `${EVENT_SELECT}
         WHERE id <> $id AND starts_at >= $today AND (starts_at >= $now OR time_kind = 'date-only') AND ${where}
         ORDER BY ${order}starts_at, id`,
      )
      .all({ id: event.id, today: startOfDayIst(istCalendarDate(now)), now: now.toISOString(), ...params }) as EventCard[];
    const runs = new Map<string, EventCard>();
    for (const row of rows) if (runOf(row) !== skip && !runs.has(runOf(row))) runs.set(runOf(row), row);
    return [...runs.values()].slice(0, 3);
  };
  if (event.organiserId !== null) {
    const rows = next("organiser_id = $organiser", "", { organiser: event.organiserId });
    if (rows.length > 0) return { from: "host", rows };
  }
  const starts = new Date(event.startsAt);
  const { fromIso, toIso } = tonightBoundsIst(starts);
  const evening = event.timeKind === "timed" && event.startsAt >= fromIso;
  const known = (value: string) => (value === "other" ? null : value);
  const rows = next(
    "starts_at >= $from AND starts_at < $to AND (area IS $area OR category IS $category)",
    "(area IS $area) + (category IS $category) DESC, ",
    {
      from: evening ? fromIso : startOfDayIst(istCalendarDate(starts)),
      to: toIso,
      area: known(event.area),
      category: known(event.category),
    },
    runOf(event),
  );
  return { from: evening ? "evening" : "day", rows };
}

/**
 * A host with a public page: one that has had at least one listed event, so a name nobody can see never gets a page. The site
 * finds it by slug, the API by id.
 */
export function loadPublicOrganiser(db: Database, key: string, by: "slug" | "id" = "slug"): OrganiserPageRow | null {
  // `by` picks one of two fixed column names, never a caller's string.
  return db
    .prepare(
      `SELECT o.id, o.name, o.slug, o.instagram, o.website, o.newcomer_note AS newcomerNote, o.skill_level AS skillLevel,
              o.what_to_bring AS whatToBring, o.typical_size AS typicalSize, o.languages,
              o.food, o.alcohol, o.taking_part AS takingPart
       FROM organiser o WHERE o.${by === "id" ? "id" : "slug"} = ? AND EXISTS (SELECT 1 FROM listable_event WHERE organiser_id = o.id)`,
    )
    .get(key) as OrganiserPageRow | null;
}

/** A host's active series, oldest first. */
export function loadActiveSeries(db: Database, organiserId: string): { id: string; repeats: string | null }[] {
  return db
    .prepare("SELECT id, rule_text AS repeats FROM series WHERE organiser_id = ? AND state = 'active' ORDER BY created_at, id")
    .all(organiserId) as { id: string; repeats: string | null }[];
}

/**
 * Collapses a multi-date run to a single card. One source record that sells 23
 * dates is 23 occurrence rows, which is right for storage, the calendar feed
 * and the API, but it means a browsing reader scrolls past the same play 23
 * times. The earliest date in the window that has not started represents the
 * run, in that date's place. With none to come it is the first, which may still
 * be on. `moreDates` counts only dates to come.
 *
 * Only the HTML listings do this. /api/events and the ICS feeds keep every
 * occurrence, because a machine consumer wants each bookable date.
 */
export function collapseRuns<T extends { source: string; sourceEventId: string; startsAt: string; timeKind: string }>(
  rows: T[],
  now: Date,
): Array<{ row: T; moreDates: number }> {
  const today = startOfDayIst(istCalendarDate(now));
  const nowIso = now.toISOString();
  const toCome = (row: T) => row.startsAt >= (row.timeKind === "date-only" ? today : nowIso);
  const entries = new Map<string, { row: T; moreDates: number }>();

  for (const row of rows) {
    const key = `${row.source}\u0000${row.sourceEventId}`;
    const existing = entries.get(key);
    if (existing && !toCome(row)) continue;
    if (existing && toCome(existing.row)) {
      existing.moreDates += 1;
      continue;
    }
    entries.delete(key); // so that it goes in at this row's place
    entries.set(key, { row, moreDates: 0 });
  }
  return [...entries.values()];
}
