import type { Database } from "bun:sqlite";
import { publicGoingAloneCount } from "@turnout/contract/app/goingAlone";
import type { EventNewcomer, OrganiserDetail } from "@turnout/contract/events";
import { AREAS } from "../catalog/area.js";
import { reviewRollup } from "../catalog/reviews.js";
import { istCalendarDate, toIstOffset, weekendRangeIst } from "../utils/time.js";
import { readCursor, readLimit, readSearch } from "./input.js";
import { readTickets } from "./price.js";
import {
  cursorForEvent,
  emptyFilters,
  eventTagIds,
  loadActiveSeries,
  loadEligibleEvent,
  loadNewcomerDetails,
  loadPublicOrganiser,
  ordersByDistance,
  parseCategories,
  queryEventPage,
  queryListingEvents,
  readFilters,
} from "./queries.js";
import { SEARCH_LIMIT, searchEvents } from "./search.js";
import { publicSourceUrl } from "./source-url.js";
import type { EventCard, NewcomerDetails, NowFn, OrganiserPageRow } from "./types.js";

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "cache-control": "public, max-age=60",
    },
  });
}

export function whatsOnThisWeekendTool(db: Database, url: URL, now: NowFn): Response {
  const filters = readFilters(url);
  const { from, to } = weekendRangeIst(now());
  filters.from = from;
  filters.to = to;
  const limit = readLimit(url);
  const rows = queryListingEvents(db, filters, now, limit, 0);
  return jsonResponse({
    generated_at: now().toISOString(),
    timezone: "Asia/Kolkata",
    city: "Hyderabad",
    window: { from, to },
    count: rows.length,
    events: rows.map((row) => toApiEvent(row, url.origin, false)),
  });
}

export function listVenuesTool(db: Database, url: URL, now: NowFn): Response {
  const { area } = readFilters(url);
  const windowStart = now().toISOString();
  const windowEnd = new Date(now().getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const params: (string | number)[] = [windowStart, windowEnd];
  let areaClause = "";
  if (area) {
    areaClause = " AND v.area = ?";
    params.push(area);
  }
  const rows = db
    .prepare(
      `SELECT v.id, v.name, v.area, v.address, v.lat, v.lng,
              COUNT(e.id) AS upcoming_count
       FROM venue v
       LEFT JOIN listable_event e ON e.venue_id = v.id
         AND e.starts_at >= ?
         AND e.starts_at < ?
       WHERE 1=1${areaClause}
       GROUP BY v.id
       HAVING upcoming_count > 0
       ORDER BY upcoming_count DESC, v.name ASC
       LIMIT 200`,
    )
    .all(...params) as Array<{
    id: string;
    name: string;
    area: string;
    address: string | null;
    lat: number | null;
    lng: number | null;
    upcoming_count: number;
  }>;
  return jsonResponse({
    generated_at: now().toISOString(),
    timezone: "Asia/Kolkata",
    count: rows.length,
    venues: rows.map((v) => ({
      id: v.id,
      name: v.name,
      area: v.area,
      address: v.address,
      lat: v.lat,
      lng: v.lng,
      upcoming_count: v.upcoming_count,
    })),
  });
}

export function listAreasTool(db: Database, now: NowFn): Response {
  const rows = queryListingEvents(db, emptyFilters(), now, 2000, 30);
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.area, (counts.get(row.area) ?? 0) + 1);
  }
  const areas = (AREAS as unknown as string[]).map((slug) => ({
    slug,
    label: areaLabel(slug),
    event_count: counts.get(slug) ?? 0,
  }));
  return jsonResponse({
    generated_at: now().toISOString(),
    timezone: "Asia/Kolkata",
    city: "Hyderabad",
    count: areas.length,
    areas,
  });
}

function areaLabel(slug: string): string {
  return slug
    .split("-")
    .map((w) => (w.length ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(" ");
}

/** An answer to an address that holds what someone typed or where they are: a phone must not keep it in its cache. */
function personal(body: unknown): Response {
  const response = jsonResponse(body);
  response.headers.set("cache-control", "no-store");
  return response;
}

export function eventsApiList(db: Database, url: URL, now: NowFn): Response {
  const filters = readFilters(url);
  const limit = readLimit(url);
  const list = (rows: EventCard[], nextCursor: string | null) => ({
    generated_at: now().toISOString(),
    timezone: "Asia/Kolkata",
    city: "Hyderabad",
    count: rows.length,
    next_cursor: nextCursor,
    events: rows.map((row) => toApiEvent(row, url.origin, false)),
  });
  const q = readSearch(url);
  if (q !== null) {
    const { rows, total, match } = searchEvents(db, q, filters, now, Math.min(limit, SEARCH_LIMIT));
    return personal({ ...list(rows, null), total, match });
  }
  const after = readCursor(url, ordersByDistance(filters));
  const candidates = queryEventPage(db, filters, now, limit + 1, after);
  const rows = candidates.slice(0, limit);
  const nextCursor =
    // candidates.length > limit means rows is non-empty
    candidates.length > limit ? Buffer.from(JSON.stringify(cursorForEvent(rows[rows.length - 1]!, filters))).toString("base64url") : null;
  const body = list(rows, nextCursor);
  return filters.lat === null ? jsonResponse(body) : personal(body);
}

export function eventsApiDetail(db: Database, publicId: string, origin: string, now: NowFn): Response {
  const row = loadEligibleEvent(db, publicId, now);
  if (!row) {
    return jsonResponse({ error: "not_found" }, 404);
  }
  const details = loadNewcomerDetails(db, row.id);
  return jsonResponse({
    ...toApiEvent(row, origin, true),
    organiser:
      details.organiserId === null
        ? null
        : {
            id: details.organiserId,
            slug: details.organiserSlug,
            name: details.organiserName,
            instagram: details.instagram,
            website: details.website,
          },
    series: details.seriesId === null ? null : { id: details.seriesId, repeats: details.repeats },
    newcomer: toNewcomer(details),
    going_alone_count: goingAloneCount(db, row.id),
  });
}

/**
 * Active members going alone to an event, as the public sees it (0 below the minimum). `web` may not import `social`, which owns
 * `going_alone`, so this is SQL only, as `catalog/reviews.ts` does for reviews. Rows are deleted once the event ends.
 */
function goingAloneCount(db: Database, eventId: string): number {
  const row = db
    .query("SELECT COUNT(*) AS n FROM going_alone g JOIN member m ON m.id = g.member_id AND m.state = 'active' WHERE g.event_id = ?")
    .get(eventId) as { n: number };
  return publicGoingAloneCount(row.n);
}

/** GET /api/organisers/:id: a host's public page as JSON, for the app's host screen. The same hosts the site's `/o/` page shows. */
export function organiserApiDetail(db: Database, id: string, origin: string): Response {
  const organiser = loadPublicOrganiser(db, id, "id");
  if (!organiser) return jsonResponse({ error: "not_found" }, 404);
  const body: OrganiserDetail = {
    id: organiser.id,
    slug: organiser.slug,
    name: organiser.name,
    url: `${origin}/o/${organiser.slug}`,
    instagram: organiser.instagram,
    website: organiser.website,
    newcomer: toNewcomer(organiser),
    series: loadActiveSeries(db, organiser.id),
    rating: reviewRollup(db, "organiser", organiser.id),
  };
  return jsonResponse(body);
}

type NewcomerFacts = Pick<NewcomerDetails | OrganiserPageRow, "newcomerNote" | "skillLevel" | "whatToBring" | "typicalSize" | "languages">;

function toNewcomer(facts: NewcomerFacts): EventNewcomer {
  return {
    note: facts.newcomerNote,
    // The table's CHECK keeps these to the contract's vocabularies.
    skill_level: facts.skillLevel as EventNewcomer["skill_level"],
    what_to_bring: facts.whatToBring,
    typical_size: facts.typicalSize as EventNewcomer["typical_size"],
    languages: parseCategories(facts.languages),
  };
}

/** data-model.md §10.1 public event shape (list item; detail adds description, alternate_ticket_urls and the host's details). */
function toApiEvent(row: EventCard, origin: string, includeDescription: boolean) {
  const path = `/e/${row.publicId}`;
  const event: Record<string, unknown> = {
    id: row.id,
    url: origin ? `${origin}${path}` : path,
    title: row.title,
    is_all_day: row.timeKind === "date-only",
    starts_at: row.timeKind === "date-only" ? null : row.startsAt,
    starts_at_local: row.timeKind === "date-only" ? istCalendarDate(new Date(row.startsAt)) : toIstOffset(row.startsAt),
    ends_at: row.endsAt,
    category: row.category,
    venue: {
      name: row.venueName,
      area: row.area,
      lat: row.latitude,
      lng: row.longitude,
    },
    is_free: row.isFree === 1,
    price_min: row.priceMin,
    price_max: null,
    currency: "INR",
    tickets: readTickets(row.tickets),
    source: { name: row.source, url: publicSourceUrl(row.sourceUrl) },
    ticket_url: publicSourceUrl(row.sourceUrl),
    image_url: row.imageUrl?.startsWith("https://") ? publicSourceUrl(row.imageUrl) : null,
    // Go-together is parked: no event can have a group. Kept for app builds that still read it.
    group_eligible: false,
    tags: eventTagIds(row),
    organiser: row.organiserId === null || row.organiserName === null ? null : { id: row.organiserId, name: row.organiserName },
  };
  if (includeDescription) {
    event.description = row.description;
    event.alternate_ticket_urls = [] as string[];
  }
  return event;
}
