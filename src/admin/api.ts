/**
 * Plain functions over the database for the admin routes. They validate their
 * input and throw HttpError; server.ts turns that into a response. Reads use
 * the read handle; the mute, host and account functions take the write handle.
 */
import type { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";
import { REVIEW_BODY_MAX } from "@turnout/contract/app/reviews";
import {
  ALCOHOL_LABELS,
  ALCOHOLS,
  type Alcohol,
  FIND_US_MAX,
  FOOD_LABELS,
  FOODS,
  type Food,
  TAKING_PART_LABELS,
  TAKING_PARTS,
  type TakingPart,
} from "@turnout/contract/events";
import { hostApp } from "@turnout/contract/hostLink";
import { normalizeHandle } from "@turnout/contract/profile";
import { scrubTyped } from "@turnout/contract/scrub";
import { z } from "zod";
import { inferArea } from "../catalog/area.js";
import { CATEGORIES } from "../catalog/category.js";
import { hasRealVenue, MANUAL_SOURCE } from "../catalog/listability.js";
import {
  attachEvent,
  confirmFindUs,
  createOrganiser,
  createSeries,
  findUsFreshSince,
  organiserSlug,
  resolveOrganiserId,
  SERIES_STATES,
  SKILL_LEVEL_LABELS,
  SKILL_LEVELS,
  type SkillLevel,
  setEventFindUs,
  setSeriesState,
  TYPICAL_SIZE_LABELS,
  TYPICAL_SIZES,
  type TypicalSize,
  updateOrganiser,
} from "../catalog/organiser.js";
import { correctVenueAddress, resolveVenueId, venueArea } from "../catalog/venue.js";
import { addMuteRule, countMuted, isMuteField, MUTE_FIELDS, type MuteField, removeMuteRule } from "../curation/mute.js";
import { DIRECT_RUN_ID, putEvent } from "../ingestion/putEvent.js";
import { SOURCE_ADAPTERS } from "../ingestion/sources/registry.js";
import { accountDetail, comingAloneForHosts, failedNotices, memberIdByPhone, reelList, rsvpEvents } from "../social/adminReads.js";
import { pepperCheck } from "../social/bans.js";
import { countPlanners } from "../social/eventChanges.js";
import { normalizePhone } from "../social/model/phone.js";
import { type EventTimes, eventEndsAt } from "../social/model/review.js";
import { DEFAULT_TUNABLES } from "../social/model/tunables.js";
import {
  banMember,
  callOffEvent,
  eraseMemberOnRequest,
  liftBan,
  moderateReview,
  passRsvpsToHost,
  publishReel,
  reinstateMember,
  replyToReview,
  suspendMember,
  undoCallOff,
  unpublishReel,
} from "../social/operator.js";
import { moderationList } from "../social/reviews.js";
import { type DayRange, hostNumbers, overview, searchNumbers } from "../social/statsReads.js";
import { addDaysToDate, endOfDayIst, formatIst, formatIstDate, istCalendarDate, istLocalToIso, startOfDayIst } from "../utils/time.js";
import { ulid } from "../utils/ulid.js";
import { isUuid } from "../utils/uuid.js";
import type { AdminFiles } from "./files.js";
import { hiddenReasons, IS_LISTED_SQL } from "./reasons.js";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const bad = (message: string) => new HttpError(400, message);

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function intParam(params: URLSearchParams, name: string, fallback: number, min: number, max: number): number {
  const raw = params.get(name);
  if (raw === null || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) throw bad(`${name} must be an integer from ${min} to ${max}`);
  return value;
}

function textParam(params: URLSearchParams, name: string): string | undefined {
  const raw = params.get(name)?.trim();
  if (!raw) return undefined;
  if (raw.length > 200) throw bad(`${name} is longer than 200 characters`);
  return raw;
}

function dateParam(params: URLSearchParams, name: string): string | undefined {
  const raw = params.get(name);
  if (!raw) return undefined;
  const parsed = new Date(`${raw}T00:00:00Z`);
  if (!DATE.test(raw) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) {
    throw bad(`${name} must be a real date as YYYY-MM-DD`);
  }
  return raw;
}

function enumParam<T extends string>(params: URLSearchParams, name: string, allowed: readonly T[]): T | undefined {
  const raw = params.get(name);
  if (!raw) return undefined;
  if (!(allowed as readonly string[]).includes(raw)) throw bad(`${name} must be one of ${allowed.join(", ")}`);
  return raw as T;
}

// ---- runs and sources ----

interface SourceRunRow {
  source: string;
  status: string;
  items_fetched: number;
  occurrences: number;
  missing_venue: number;
  error: string | null;
}

const sourceRunView = (row: SourceRunRow & { sync_run_id?: string; started_at?: string }) => ({
  ...(row.sync_run_id ? { runId: row.sync_run_id, startedAt: row.started_at } : {}),
  source: row.source,
  status: row.status,
  itemsFetched: row.items_fetched,
  occurrences: row.occurrences,
  missingVenue: row.missing_venue,
  error: row.error,
});

interface RunRow {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: string;
  events_fetched: number;
  events_created: number;
  events_updated: number;
  events_delisted: number;
  error: string | null;
}

function runView(db: Database, row: RunRow) {
  const sources = db
    .prepare(
      "SELECT source, outcome AS status, items_fetched, occurrences, missing_venue, error FROM sync_run_source WHERE sync_run_id = ? ORDER BY source",
    )
    .all(row.id) as SourceRunRow[];
  return {
    id: row.id,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    status: row.status,
    eventsFetched: row.events_fetched,
    eventsCreated: row.events_created,
    eventsUpdated: row.events_updated,
    eventsDelisted: row.events_delisted,
    error: row.error,
    sources: sources.map(sourceRunView),
  };
}

export function listSources(db: Database) {
  const recent = db.prepare(
    `SELECT s.sync_run_id, r.started_at, s.source, s.outcome AS status, s.items_fetched, s.occurrences, s.missing_venue, s.error
     FROM sync_run_source s JOIN sync_run r ON r.id = s.sync_run_id
     WHERE s.source = ? ORDER BY r.started_at DESC LIMIT 7`,
  );
  return SOURCE_ADAPTERS.map((adapter) => ({
    name: adapter.name,
    optIn: adapter.optIn === true,
    recentRuns: (recent.all(adapter.name) as (SourceRunRow & { sync_run_id: string; started_at: string })[]).map(sourceRunView),
  }));
}

export function listRuns(db: Database, params: URLSearchParams) {
  const limit = intParam(params, "limit", 20, 1, 200);
  // The row events added by hand hang from is not a sync anyone ran.
  const rows = db
    .prepare("SELECT *, state AS status FROM sync_run WHERE id != ? ORDER BY started_at DESC LIMIT ?")
    .all(DIRECT_RUN_ID, limit) as RunRow[];
  return { runs: rows.map((row) => runView(db, row)) };
}

/** `agent:grok` writes its report under `<runId>-grok`; anything else has none. */
function readAgentReport(agentRunsDir: string, runId: string, source: string): unknown {
  const harness = source.startsWith("agent:") ? source.slice("agent:".length) : "";
  if (!/^[a-z0-9_-]+$/i.test(harness)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(agentRunsDir, `${runId}-${harness}`, "report.json"), "utf8"));
  } catch {
    return null; // absent or half-written: the panel shows the run without it
  }
}

export function getRun(db: Database, id: string, agentRunsDir: string) {
  if (!isUuid(id)) throw bad("run id must be a uuid");
  const row = db.prepare("SELECT *, state AS status FROM sync_run WHERE id = ?").get(id) as RunRow | null;
  if (!row) throw new HttpError(404, "no such run");
  const run = runView(db, row);
  const agentReports: Record<string, unknown> = {};
  for (const source of run.sources) {
    if (source.source.startsWith("agent:")) agentReports[source.source] = readAgentReport(agentRunsDir, id, source.source);
  }
  return { ...run, agentReports };
}

// ---- events ----

const STATUSES = ["active", "delisted", "cancelled"] as const;
const VISIBILITIES = ["listed", "hidden"] as const;

interface EventListRow {
  id: string;
  source: string;
  source_event_id: string;
  title: string;
  starts_at: string;
  time_kind: string;
  venue_name: string | null;
  area: string;
  category: string;
  price_min: number | null;
  is_free: number;
  booking_url: string | null;
  status: string;
  listed: number;
  book_taps: number;
  said_booked: number;
}

export function listEvents(db: Database, params: URLSearchParams) {
  const where: string[] = [];
  const values: (string | number)[] = [];
  const add = (clause: string, ...bound: (string | number)[]) => {
    where.push(clause);
    values.push(...bound);
  };

  const source = textParam(params, "source");
  if (source) add("EXISTS (SELECT 1 FROM listing l JOIN source s ON s.id = l.source_id WHERE l.event_id = event.id AND s.key = ?)", source);
  const status = enumParam(params, "status", STATUSES);
  if (status) add("event.state = ?", status);
  const visibility = enumParam(params, "visibility", VISIBILITIES);
  if (visibility) add(visibility === "listed" ? IS_LISTED_SQL : `NOT ${IS_LISTED_SQL}`);
  const category = textParam(params, "category");
  if (category) add("event.category = ?", category);
  const area = textParam(params, "area");
  if (area) add("event.area = ?", area);
  const from = dateParam(params, "from");
  if (from) add("event.starts_at >= ?", startOfDayIst(from));
  const to = dateParam(params, "to");
  if (to) add("event.starts_at <= ?", endOfDayIst(to));
  const q = textParam(params, "q");
  if (q) {
    const like = `%${q.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;
    add("(LOWER(event.title) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(event.venue_name, '')) LIKE ? ESCAPE '\\')", like, like);
  }

  const page = intParam(params, "page", 1, 1, 1_000_000);
  const pageSize = intParam(params, "pageSize", 50, 1, 200);
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const total = (db.prepare(`SELECT COUNT(*) c FROM event_summary AS event ${clause}`).get(...values) as { c: number }).c;
  const rows = db
    .prepare(
      `SELECT event.id, event.source, event.source_event_id, event.title, event.starts_at, event.time_kind, event.venue_name, event.area,
              event.category, event.price_min, event.is_free, event.booking_url, event.state AS status, ${IS_LISTED_SQL} AS listed,
              (SELECT COUNT(*) FROM outbound_click c WHERE c.event_id = event.id) AS book_taps,
              (SELECT COUNT(*) FROM booking_answer b WHERE b.event_id = event.id AND b.is_booked = 1) AS said_booked
       FROM event_summary AS event ${clause} ORDER BY event.starts_at DESC, event.id LIMIT ? OFFSET ?`,
    )
    .all(...values, pageSize, (page - 1) * pageSize) as EventListRow[];

  return {
    total,
    page,
    pageSize,
    events: rows.map((row) => ({
      id: row.id,
      source: row.source,
      sourceEventId: row.source_event_id,
      title: row.title,
      startsAt: row.starts_at,
      timeKind: row.time_kind,
      venueName: row.venue_name,
      area: row.area,
      category: row.category,
      priceMin: row.price_min,
      isFree: row.is_free === 1,
      sourceUrl: row.booking_url,
      status: row.status,
      listed: row.listed === 1,
      hiddenReasons: row.listed === 1 ? [] : hiddenReasons(db, row.id),
      /** Booking links opened, from the app and the site. Every tap counts. */
      bookTaps: row.book_taps,
      /** Members who answered "Yes, I booked". Only app members are asked, and not all answer. */
      saidBooked: row.said_booked,
    })),
  };
}

interface ListingSummary {
  id: string;
  source: string;
  title: string;
  startsAt: string;
  venueName: string | null;
  url: string;
  isPrimary: number;
  status: string;
}

export function getEvent(db: Database, id: string, now: Date) {
  const row = db
    .prepare(
      `SELECT event.*, ${IS_LISTED_SQL} AS listed, (SELECT name FROM organiser WHERE id = event.organiser_id) AS host
       FROM event_summary AS event WHERE event.id = ?`,
    )
    .get(id) as
    | (Record<string, unknown> & {
        state: string;
        starts_at: string;
        ends_at: string | null;
        time_kind: EventTimes["timeKind"];
        listed: number;
        source: string | null;
        source_event_id: string | null;
      })
    | null;
  if (!row) throw new HttpError(404, "no such event");

  // Every listing dedupe linked to this event, the primary first: what each source said about it.
  const listings = db
    .prepare(
      `SELECT l.id, s.key AS source, l.src_title AS title, l.src_starts_at AS startsAt, l.src_venue_name AS venueName,
              l.src_url AS url, l.is_primary AS isPrimary, l.state AS status
       FROM listing l JOIN source s ON s.id = l.source_id WHERE l.event_id = ? ORDER BY l.is_primary DESC, s.key, l.id`,
    )
    .all(id) as ListingSummary[];

  const payload = db
    .prepare(
      "SELECT body, fetched_at AS fetchedAt FROM raw_payload WHERE source = ? AND source_event_id = ? ORDER BY fetched_at DESC, id DESC LIMIT 1",
    )
    .get(row.source, row.source_event_id) as { body: string; fetchedAt: string } | null;
  let rawPayload: { fetchedAt: string; body: unknown } | null = null;
  if (payload) {
    try {
      rawPayload = { fetchedAt: payload.fetchedAt, body: JSON.parse(payload.body) };
    } catch {
      rawPayload = { fetchedAt: payload.fetchedAt, body: payload.body };
    }
  }

  const { listed, ...event } = row;
  return {
    event: { ...event, categories: parseList(row.categories), tags: parseList(row.tags) },
    listed: listed === 1,
    hiddenReasons: listed === 1 ? [] : hiddenReasons(db, id),
    listings,
    rawPayload,
    /** How many members hear of it when the event is called off now. Null once it is over: there is nobody left to warn. */
    toTell:
      now < eventEndsAt({ startsAt: row.starts_at, endsAt: row.ends_at, timeKind: row.time_kind }, DEFAULT_TUNABLES)
        ? countPlanners(db, id, now)
        : null,
  };
}

function parseList(value: unknown): unknown[] {
  try {
    const parsed = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// ---- mutes ----

interface MuteRow {
  id: string;
  field: MuteField;
  value: string;
  note: string | null;
  created_at: string;
}

const muteView = (db: Database, row: MuteRow, now: Date) => ({
  id: row.id,
  field: row.field,
  value: row.value,
  note: row.note,
  createdAt: row.created_at,
  hides: countMuted(db, row.field, row.value, now),
});

export function listMutes(db: Database, now: Date) {
  const rows = db.prepare("SELECT id, field, value, note, created_at FROM mute_rule ORDER BY field, value").all() as MuteRow[];
  return { mutes: rows.map((row) => muteView(db, row, now)) };
}

export function createMute(db: Database, body: unknown, now: Date) {
  if (typeof body !== "object" || body === null) throw bad("body must be a JSON object");
  const { field, value, note } = body as Record<string, unknown>;
  if (typeof field !== "string" || !isMuteField(field)) throw bad(`field must be one of ${MUTE_FIELDS.join(", ")}`);
  if (typeof value !== "string" || !value.trim() || value.length > 200) throw bad("value must be 1 to 200 characters");
  if (note !== undefined && note !== null && (typeof note !== "string" || note.length > 500))
    throw bad("note must be a string of at most 500 characters");

  addMuteRule(db, field, value, typeof note === "string" && note.trim() ? note.trim() : undefined);
  const row = db
    .prepare("SELECT id, field, value, note, created_at FROM mute_rule WHERE field = ? AND value = ?")
    .get(field, value.trim()) as MuteRow;
  return muteView(db, row, now);
}

export function deleteMute(db: Database, id: string): void {
  const row = db.prepare("SELECT field, value FROM mute_rule WHERE id = ?").get(id) as { field: MuteField; value: string } | null;
  if (!row) throw new HttpError(404, "no such mute rule");
  removeMuteRule(db, row.field, row.value);
}

/** The body, read with a strict schema: a field the route does not know is a 400, and so is a reason outside the fixed list. */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw bad(parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  return parsed.data;
}

// ---- accounts, bans and failed notices ----

/**
 * The ban pepper, or a 503: without the same BAN_PEPPER as the app, a number hashed here would never match one hashed there. The app
 * leaves a fingerprint of its pepper in the database; a different value here answers 503 the same as no value.
 */
function needPepper(db: Database, pepper: string | null | undefined): string {
  if (!pepper) throw new HttpError(503, "BAN_PEPPER is not set on the admin process");
  if (pepperCheck(db, pepper) === "mismatch") throw new HttpError(503, "BAN_PEPPER on the admin process is not the app's value");
  return pepper;
}

/** Deletes the files an erased account pointed at. A miss is left for the app's nightly sweep, which removes any file no row points at. */
async function deleteStored(files: AdminFiles | null, keys: readonly string[]): Promise<void> {
  if (files === null) return;
  for (const key of keys) await files.store.delete(key).catch(() => {});
}

export function getAccount(db: Database, memberId: string) {
  const account = accountDetail(db, memberId);
  if (account === null) throw new HttpError(404, "no such account");
  return account;
}

const ACCOUNT_ERRORS = {
  not_found: new HttpError(404, "no such account"),
  not_allowed: new HttpError(409, "that is not possible from this account's current state"),
} as const;

export function suspendAction(db: Database, memberId: string, now: Date) {
  const result = suspendMember(db, memberId, now);
  if (!result.ok) throw ACCOUNT_ERRORS[result.error];
  return { memberId, status: "suspended" as const };
}

export function reinstateAction(db: Database, pepper: string | null | undefined, memberId: string, now: Date) {
  const result = reinstateMember(db, needPepper(db, pepper), memberId, now);
  if (!result.ok) {
    throw result.error === "not_allowed"
      ? new HttpError(409, "only a suspended or stopped account can be reinstated")
      : ACCOUNT_ERRORS.not_found;
  }
  return { memberId, status: (accountDetail(db, memberId)?.status ?? "active") as string };
}

export async function banAction(db: Database, pepper: string | null | undefined, files: AdminFiles | null, memberId: string, now: Date) {
  const result = banMember(db, needPepper(db, pepper), memberId, now);
  if (!result.ok) throw ACCOUNT_ERRORS.not_found;
  await deleteStored(files, result.fileKeys);
  return { memberId, status: "banned" as const };
}

/** Erases an account the member asked to have erased. No ban row and no pepper: the number can sign up again. */
export async function eraseAction(db: Database, files: AdminFiles | null, memberId: string, now: Date) {
  const result = eraseMemberOnRequest(db, memberId, now);
  if (!result.ok) throw ACCOUNT_ERRORS.not_found;
  await deleteStored(files, result.fileKeys);
  return { memberId, status: "deleted" as const };
}

const phoneBody = z.strictObject({ phone: z.string().trim().min(1).max(32) });
const E164 = /^\+[1-9]\d{6,14}$/;

/** The number the operator typed, as E.164: any number already written as +country digits, or an Indian mobile in any common form. */
const operatorPhone = (raw: string): string | null => {
  const compact = raw.replace(/[\s\-().]/g, "");
  return E164.test(compact) ? compact : normalizePhone(raw);
};

/** Finds an account by the number on it, for a request that arrives from a phone number and not a member id. */
export function findAccountByPhone(db: Database, body: unknown) {
  const { phone } = parseBody(phoneBody, body);
  const e164 = operatorPhone(phone);
  if (e164 === null) throw bad("phone is not a number this service can hold, send the full number with its country code, starting with +");
  const memberId = memberIdByPhone(db, e164);
  if (memberId === null) throw ACCOUNT_ERRORS.not_found;
  return { memberId };
}

export function liftBanAction(db: Database, pepper: string | null | undefined, body: unknown, now: Date) {
  const { phone } = parseBody(phoneBody, body);
  const e164 = operatorPhone(phone);
  if (e164 === null) throw bad("phone is not a number this service can hold, send the full number with its country code, starting with +");
  if (!liftBan(db, needPepper(db, pepper), e164, now).ok) throw new HttpError(404, "that number is not on the ban list");
  return { lifted: true as const };
}

export function listFailedNotices(db: Database, params: URLSearchParams) {
  enumParam(params, "status", ["failed"] as const);
  return { notices: failedNotices(db) };
}

/** Members coming alone who asked for the host to know their first name, per event inside its host window. Read only. */
export const listComingAlone = (db: Database, now: Date) => ({ events: comingAloneForHosts(db, now) });

/** Every reel, published or not, with its show. */
export const listAdminReels = (db: Database, now: Date) => ({ reels: reelList(db, now) });

const reelBody = z.strictObject({ eventId: z.string().trim().min(1).max(100), link: z.string().trim().min(1).max(300) });

const REEL_ERRORS = {
  bad_link: bad("link is not an Instagram reel or post link, or a shortcode"),
  not_listable: new HttpError(409, "that event is over or not listed, so its reel would never be on the feed"),
  other_show: new HttpError(409, "that reel is already on another show"),
} as const;

export function addReelAction(db: Database, body: unknown, now: Date) {
  const { eventId, link } = parseBody(reelBody, body);
  const result = publishReel(db, eventId, link, now);
  if (!result.ok) throw REEL_ERRORS[result.error];
  return { reelId: result.reelId };
}

export function unpublishReelAction(db: Database, reelId: string, now: Date) {
  if (!unpublishReel(db, reelId, now)) throw new HttpError(404, "no such reel");
  return { reelId, unpublished: true as const };
}

// ---- organisers, series and an event's host ----

interface OrganiserRow {
  id: string;
  name: string;
  slug: string;
  instagram: string | null;
  website: string | null;
  isPartner: number;
  newcomerNote: string | null;
  skillLevel: SkillLevel | null;
  whatToBring: string | null;
  typicalSize: TypicalSize | null;
  languages: string;
  food: Food | null;
  alcohol: Alcohol | null;
  takingPart: TakingPart | null;
  findUs: string | null;
  findUsVenueId: string | null;
  /** 1 when the line is too old to show members, so the operator has to ask the host again. */
  findUsStale: number;
  updatedAt: string;
  upcomingEvents: number;
}

interface SeriesRow {
  id: string;
  organiserId: string;
  title: string;
  ruleText: string | null;
  defaultVenueId: string | null;
  state: (typeof SERIES_STATES)[number];
  upcomingEvents: number;
}

/** Every host with its events still to come and its series, plus the vocabularies the edit form offers. Contacts are not part of it. */
export function listOrganisers(db: Database, now: Date) {
  const today = startOfDayIst(istCalendarDate(now));
  const organisers = db
    .prepare(
      `SELECT o.id, o.name, o.slug, o.instagram, o.website, o.is_partner AS isPartner, o.newcomer_note AS newcomerNote,
              o.skill_level AS skillLevel, o.what_to_bring AS whatToBring, o.typical_size AS typicalSize, o.languages,
              o.food, o.alcohol, o.taking_part AS takingPart, o.find_us AS findUs,
              o.find_us_venue_id AS findUsVenueId,
              o.find_us IS NOT NULL AND o.find_us_checked_at < ?2 AS findUsStale, o.updated_at AS updatedAt,
              (SELECT COUNT(*) FROM event e WHERE e.organiser_id = o.id AND e.state = 'active' AND e.starts_at >= ?1) AS upcomingEvents
       FROM organiser o ORDER BY o.name COLLATE NOCASE, o.id`,
    )
    .all(today, findUsFreshSince(now)) as OrganiserRow[];
  const series = db
    .prepare(
      `SELECT s.id, s.organiser_id AS organiserId, s.title, s.rule_text AS ruleText, s.default_venue_id AS defaultVenueId, s.state,
              (SELECT COUNT(*) FROM event e WHERE e.series_id = s.id AND e.state = 'active' AND e.starts_at >= ?) AS upcomingEvents
       FROM series s ORDER BY s.title COLLATE NOCASE, s.id`,
    )
    .all(today) as SeriesRow[];
  // Where each host's events have been: the places their line on how to find them can be about.
  const places = db
    .prepare(
      `SELECT e.organiser_id AS organiserId, v.id AS value, v.name AS label FROM event e JOIN venue v ON v.id = e.venue_id
       WHERE e.organiser_id IS NOT NULL
       UNION SELECT o.id, v.id, v.name FROM organiser o JOIN venue v ON v.id = o.find_us_venue_id
       ORDER BY label, value`,
    )
    .all() as { organiserId: string; value: string; label: string }[];
  return {
    organisers: organisers.map((row) => ({
      ...row,
      places: places.filter((place) => place.organiserId === row.id),
      isPartner: row.isPartner === 1,
      findUsStale: row.findUsStale === 1,
      languages: parseList(row.languages).map(String),
    })),
    series,
    skillLevels: SKILL_LEVELS.map((value) => ({ value, label: SKILL_LEVEL_LABELS[value] })),
    typicalSizes: TYPICAL_SIZES.map((value) => ({ value, label: TYPICAL_SIZE_LABELS[value] })),
    foods: FOODS.map((value) => ({ value, label: FOOD_LABELS[value] })),
    alcohols: ALCOHOLS.map((value) => ({ value, label: ALCOHOL_LABELS[value] })),
    takingParts: TAKING_PARTS.map((value) => ({ value, label: TAKING_PART_LABELS[value] })),
    seriesStates: SERIES_STATES,
  };
}

/** Free text the operator may clear: an empty string is stored as null. */
const clearable = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((value) => value || null);

/** One public line on how to find the host at the door. */
const findUsLine = clearable(FIND_US_MAX)
  .transform((value) => value?.replace(/\s+/g, " ") ?? null)
  .refine(
    (value) => value === null || scrubTyped(value) === value,
    "everyone can read this line, so leave out phone numbers and email addresses",
  );

const organiserFields = {
  name: z.string().trim().min(1).max(120),
  // The handle without the @, as Instagram allows it.
  instagram: clearable(31)
    .transform((value) => value?.replace(/^@/, "") || null)
    .refine(
      (value) => value === null || /^[A-Za-z0-9._]{1,30}$/.test(value),
      "an Instagram handle is letters, digits, dots and underscores",
    ),
  // Only http(s), so a stored link can never run script on the public page.
  website: clearable(300).refine(
    (value) => value === null || (/^https?:\/\//i.test(value) && URL.canParse(value)),
    "a website is an http or https link",
  ),
  isPartner: z.boolean(),
  newcomerNote: clearable(1000),
  skillLevel: z.enum(SKILL_LEVELS).nullable(),
  whatToBring: clearable(300),
  typicalSize: z.enum(TYPICAL_SIZES).nullable(),
  languages: z.array(z.string().trim().min(1).max(40)).max(10),
  food: z.enum(FOODS).nullable(),
  alcohol: z.enum(ALCOHOLS).nullable(),
  takingPart: z.enum(TAKING_PARTS).nullable(),
  /** The line and the venue it is about. An event anywhere else does not show it. */
  findUs: z.strictObject({ line: findUsLine.pipe(z.string("write the line")), venueId: z.string().trim().min(1).max(100) }).nullable(),
};

const organiserUpdate = z.strictObject(organiserFields).partial();
const organiserCreate = z.strictObject({
  ...z.strictObject(organiserFields).partial().shape,
  name: organiserFields.name,
  slug: z
    .string()
    .trim()
    .max(80)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "a slug is lowercase letters and digits joined by hyphens")
    .optional(),
});

function knownPlace(db: Database, findUs: { venueId: string } | null | undefined) {
  if (findUs && !db.query("SELECT 1 FROM venue WHERE id = ?").get(findUs.venueId)) throw new HttpError(404, "no such venue");
}

export function createOrganiserAction(db: Database, body: unknown, now: Date) {
  const { slug, ...fields } = parseBody(organiserCreate, body);
  const chosen = slug ?? organiserSlug(fields.name);
  if (!chosen) throw bad("that name gives no slug; set one");
  knownPlace(db, fields.findUs);
  const id = createOrganiser(db, chosen, fields, now.toISOString());
  if (id === null) throw new HttpError(409, `the slug ${chosen} is taken`);
  return { id, slug: chosen };
}

export function updateOrganiserAction(db: Database, id: string, body: unknown, now: Date) {
  const fields = parseBody(organiserUpdate, body);
  knownPlace(db, fields.findUs);
  if (!updateOrganiser(db, id, fields, now.toISOString())) throw new HttpError(404, "no such organiser");
  return { id };
}

/** The host was asked again and their line is still right, so members see it for another 60 days. */
export function confirmFindUsAction(db: Database, id: string, now: Date) {
  if (!confirmFindUs(db, id, now.toISOString())) throw new HttpError(404, "no such organiser, or it has no line");
  return { id };
}

const seriesCreate = z.strictObject({
  organiserId: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(160),
  ruleText: clearable(160).optional(),
  defaultVenueId: clearable(100).optional(),
});

export function createSeriesAction(db: Database, body: unknown, now: Date) {
  const { organiserId, title, ruleText, defaultVenueId } = parseBody(seriesCreate, body);
  const id = createSeries(
    db,
    { organiserId, title, ruleText: ruleText ?? null, defaultVenueId: defaultVenueId ?? null },
    now.toISOString(),
  );
  if (id === null) throw new HttpError(404, "no such organiser or venue");
  return { id };
}

const seriesUpdate = z.strictObject({ state: z.enum(SERIES_STATES) });

export function updateSeriesAction(db: Database, id: string, body: unknown, now: Date) {
  if (!setSeriesState(db, id, parseBody(seriesUpdate, body).state, now.toISOString())) throw new HttpError(404, "no such series");
  return { id };
}

const eventHost = z.strictObject({
  organiserId: clearable(100),
  seriesId: clearable(100),
  newcomerNote: clearable(1000),
  /** Left out, the event keeps the line it has. */
  findUs: findUsLine.optional(),
});

const HOST_ERRORS = {
  no_event: new HttpError(404, "no such event"),
  no_organiser: new HttpError(404, "no such organiser"),
  no_series: new HttpError(409, "no such series for that organiser"),
} as const;

/** Sets an event's host, series, newcomer note and findUs line in one write. Null clears each. */
export function setEventHostAction(db: Database, eventId: string, body: unknown, now: Date) {
  const result = attachEvent(db, eventId, parseBody(eventHost, body), now.toISOString());
  if (!result.ok) throw HOST_ERRORS[result.error];
  return { eventId };
}

// ---- events the operator adds by hand ----

/**
 * How people reach the host or book, as the link the app opens: an Indian mobile number becomes a WhatsApp chat, a bare name an
 * Instagram page, and a link stays as typed. `hostApp` then decides what people see: "I'm coming" for WhatsApp and Instagram, Book for
 * any other page, which has to be https. Null for anything else.
 */
export function hostLinkFrom(typed: string): string | null {
  const text = typed.trim();
  if (/^https?:\/\//i.test(text)) return URL.canParse(text) && (hostApp(text) !== null || isBookingPage(new URL(text))) ? text : null;
  if (/^[\d\s()+.-]+$/.test(text)) {
    const phone = normalizePhone(text);
    return phone === null ? null : `https://wa.me/${phone.slice(1)}`;
  }
  const handle = normalizeHandle("instagram", text);
  return handle === null ? null : `https://www.instagram.com/${handle}/`;
}

/** A page on the public web, with no name or password in its address. */
const isBookingPage = (url: URL): boolean =>
  url.protocol === "https:" && /\.[a-z]{2,}$/i.test(url.hostname) && url.username === "" && url.password === "";

/** A Hyderabad wall-clock time as a datetime-local input sends it, read into an ISO instant. */
const istLocal = z.string().transform((value, ctx) => {
  const iso = istLocalToIso(value);
  if (iso !== null) return iso;
  ctx.issues.push({ code: "custom", input: value, message: "a time is a real date and time, like 2026-10-18T19:30" });
  return z.NEVER;
});

const manualEventBody = z
  .strictObject({
    title: z.string().trim().min(1).max(200),
    startsAt: istLocal,
    endsAt: istLocal.nullable(),
    venue: z.string().trim().min(1).max(200).refine(hasRealVenue, "name the place; an event without one is never listed"),
    address: clearable(300),
    category: z.enum(CATEGORIES),
    /** 0 is free, null is not known. */
    priceInr: z.number().int().min(0).max(100_000).nullable(),
    host: z.string().trim().min(1).max(120),
    link: z.string().trim().min(1).max(500),
    description: clearable(5000),
    /** Left out, the event keeps the line it has. */
    findUs: findUsLine.optional(),
    /** Delisted takes the event down. It can be put back. */
    state: z.enum(["active", "delisted"]).default("active"),
  })
  .refine((event) => event.endsAt === null || event.endsAt > event.startsAt, "the end is after the start");

/** What an edit needs to know about the event before it changes. Null for a new one. */
interface HeldEvent {
  state: string;
  source: string | null;
  startsAt: string;
  venueId: string | null;
  address: string | null;
  organiserId: string | null;
  host: string | null;
  newcomerNote: string | null;
}

/** The host a typed name means. Refuses a name that only looks like another host's, or its people would share with the wrong one. */
function hostNamed(db: Database, name: string, at: string): string {
  const id = resolveOrganiserId(db, name, at);
  if (id === null) throw bad("host: write the name in Latin letters or digits");
  const known = (db.query("SELECT name FROM organiser WHERE id = ?").get(id) as { name: string }).name;
  if (known.toLowerCase() === name.toLowerCase()) return id;
  throw new HttpError(409, `host: that name reads as the host "${known}". Type it that way, or add the new host on the Hosts page first`);
}

/** Writes the event and what hangs from it: the venue, the host by name, and the host's Instagram name when it has none yet. */
function writeManualEvent(db: Database, id: string, event: z.infer<typeof manualEventBody>, held: HeldEvent | null, now: Date) {
  const link = hostLinkFrom(event.link);
  if (link === null) throw bad("link: a WhatsApp number or link, an Instagram name or link, or a booking page that starts with https://");
  const at = now.toISOString();
  if (event.startsAt !== held?.startsAt) {
    // The people on its list said they are coming to the date that has passed.
    if (held !== null && held.startsAt <= at) throw new HttpError(409, "this event has started. Add the next date as a new event");
    if (event.startsAt <= at) throw bad("startsAt: that time has passed");
  }
  return db
    .transaction(() => {
      const organiserId = held !== null && held.host === event.host ? held.organiserId : hostNamed(db, event.host, at);
      const named = inferArea(event.venue, event.address);
      const venueId = resolveVenueId(db, { name: event.venue, address: event.address, area: named, nowIso: at });
      // A venue keeps its first address, so a corrected one has to be written over it.
      if (venueId !== null && venueId === held?.venueId && event.address !== null && event.address !== held.address) {
        correctVenueAddress(db, venueId, { eventId: id, address: event.address, area: named }, at);
      }
      putEvent(db, {
        id,
        source: MANUAL_SOURCE,
        origin: "operator",
        title: event.title,
        description: event.description,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        venueId,
        venueName: event.venue,
        address: event.address,
        category: event.category,
        // As sync does: the venue may know the area when the text did not.
        area: named !== "other" ? named : (venueArea(db, venueId) ?? "other"),
        priceMin: event.priceInr,
        isFree: event.priceInr === 0,
        url: link,
        organiser: event.host,
        state: event.state,
        at,
      });
      // putEvent maps the host once. Another host moves the event, and out of the old host's series.
      if (held !== null && held.organiserId !== organiserId) {
        attachEvent(db, id, { organiserId, seriesId: null, newcomerNote: held.newcomerNote }, at);
      }
      if (event.findUs !== undefined) setEventFindUs(db, id, event.findUs, at);
      const instagram = hostApp(link) === "instagram" ? normalizeHandle("instagram", link) : null;
      const host = db.query("SELECT o.id, o.instagram FROM event e JOIN organiser o ON o.id = e.organiser_id WHERE e.id = ?").get(id) as {
        id: string;
        instagram: string | null;
      } | null;
      if (instagram !== null && host?.instagram === null) updateOrganiser(db, host.id, { instagram }, at);
      return { eventId: id, link };
    })
    .immediate();
}

/** Adds an event no site lists, for a host who takes people over WhatsApp or Instagram or has a booking page of their own. */
export function createManualEventAction(db: Database, body: unknown, now: Date) {
  return writeManualEvent(db, ulid(now), parseBody(manualEventBody, body), null, now);
}

/** Changes an event added here. What a site lists comes from the site. */
export function updateManualEventAction(db: Database, id: string, body: unknown, now: Date) {
  const event = parseBody(manualEventBody, body);
  const held = db
    .query(
      `SELECT source, state, starts_at AS startsAt, venue_id AS venueId, address, organiser_id AS organiserId,
              (SELECT name FROM organiser WHERE id = organiser_id) AS host, newcomer_note AS newcomerNote
       FROM event_summary WHERE id = ?`,
    )
    .get(id) as HeldEvent | null;
  if (held === null) throw HOST_ERRORS.no_event;
  if (held.source !== MANUAL_SOURCE)
    throw new HttpError(409, `this event comes from ${held.source ?? "a site"}, so it cannot be edited here`);
  if (held.state === "cancelled") throw new HttpError(409, "this event is called off: undo that first, then edit it");
  return writeManualEvent(db, id, event, held, now);
}

/** Calls an event off, a listed one or one added here. The ticker in the app's process tells the members. */
export function callOffEventAction(db: Database, id: string, now: Date) {
  const result = callOffEvent(db, id, now);
  if (result.ok) return { members: result.members };
  throw result.error === "not_found" ? HOST_ERRORS.no_event : new HttpError(409, "this event is over or already called off");
}

export function undoCallOffAction(db: Database, id: string, now: Date) {
  const result = undoCallOff(db, id, now);
  if (result.ok) return { ok: true };
  throw result.error === "not_found" ? HOST_ERRORS.no_event : new HttpError(409, "this event is not called off");
}

// ---- "I'm coming" lists ----

/** How many people said they are coming, per event. Counts only. */
export const listRsvps = (db: Database, now: Date) => ({ events: rsvpEvents(db, now) });

/**
 * The message to send an event's host: how many said they are coming, and the details of those who agreed to share them. Marks them as
 * passed on, so the member's app says the host has them.
 */
export function passRsvpsAction(db: Database, eventId: string, now: Date) {
  const guests = passRsvpsToHost(db, eventId, now);
  if (guests === null) throw new HttpError(409, "this list is closed: the event has started, is hidden, or can be booked on a page now");
  if (guests.length === 0) throw new HttpError(409, "nobody has agreed to share their details with this host");
  const event = db
    .query(
      `SELECT title, starts_at AS startsAt, time_kind AS timeKind,
              (SELECT COUNT(*) FROM rsvp r JOIN member m ON m.id = r.member_id AND m.state = 'active' WHERE r.event_id = event.id AND r.left_at IS NULL) AS coming
       FROM event WHERE id = ?`,
    )
    .get(eventId) as { title: string; startsAt: string; timeKind: string; coming: number };
  const when = event.timeKind === "date-only" ? formatIstDate(event.startsAt) : formatIst(event.startsAt);
  const lines = guests.map((guest, index) =>
    [`${index + 1}. ${guest.firstName ?? "No name"}`, guest.phone, ...(guest.instagram ? [`instagram.com/${guest.instagram}`] : [])].join(
      ", ",
    ),
  );
  return {
    guests: guests.length,
    text: [
      `${event.title}, ${when}`,
      `Said on Turnout they plan to come: ${event.coming}`,
      `Agreed to share their details with you: ${guests.length}`,
      "",
      ...lines,
      "",
      "Please use these for this event only, and delete them after it.",
    ].join("\n"),
  };
}

// ---- reviews ----

const REVIEW_STATE_LIST = ["visible", "hidden", "removed"] as const;

/** Member reviews for moderation, newest first, optionally one state. */
export function listAdminReviews(db: Database, params: URLSearchParams) {
  return { reviews: moderationList(db, enumParam(params, "state", REVIEW_STATE_LIST) ?? null) };
}

const MODERATE = { hide: "hidden", remove: "removed", restore: "visible" } as const;

/** Hide, remove or restore a review. Each change is an operator_action row. */
export function moderateReviewAction(db: Database, reviewId: string, verb: string, now: Date) {
  if (!Object.hasOwn(MODERATE, verb)) throw bad("action must be hide, remove or restore");
  const state = MODERATE[verb as keyof typeof MODERATE];
  if (!moderateReview(db, reviewId, state, now)) throw new HttpError(404, "no such review");
  return { reviewId, state };
}

const replyBody = z.strictObject({ reply: z.string().trim().min(1).max(REVIEW_BODY_MAX) });

/** The host's one reply, entered by the operator on the host's behalf. The reviewer gets a host_reply notice. */
export function replyToReviewAction(db: Database, reviewId: string, body: unknown, now: Date) {
  const { reply } = parseBody(replyBody, body);
  const result = replyToReview(db, reviewId, reply, now);
  if (!result.ok) {
    throw result.error === "not_found" ? new HttpError(404, "no such review") : new HttpError(409, "this review already has a reply");
  }
  return { reviewId, replied: true as const };
}

// ---- numbers and searches ----

const RANGE_DAYS_MAX = 366;

/** The IST days to count: `from` and `to`, or the last `days` ending today. */
function rangeParams(params: URLSearchParams, now: Date): DayRange {
  const from = dateParam(params, "from");
  const to = dateParam(params, "to");
  if (from === undefined && to === undefined) {
    const today = istCalendarDate(now);
    return { from: addDaysToDate(today, 1 - intParam(params, "days", 30, 1, RANGE_DAYS_MAX)), to: today };
  }
  if (from === undefined || to === undefined) throw bad("from and to go together");
  if (from > to) throw bad("from is after to");
  if (to >= addDaysToDate(from, RANGE_DAYS_MAX)) throw bad(`a range is at most ${RANGE_DAYS_MAX} days`);
  return { from, to };
}

export function getNumbers(db: Database, params: URLSearchParams, now: Date, excluded: readonly string[]) {
  const range = rangeParams(params, now);
  return { range, ...overview(db, range, excluded) };
}

/** One host's numbers, with the message the operator sends them. */
export function getHostNumbers(db: Database, hostId: string, params: URLSearchParams, now: Date, excluded: readonly string[]) {
  const range = rangeParams(params, now);
  const numbers = hostNumbers(db, hostId, range, excluded);
  if (numbers === null) throw new HttpError(404, "no such host");
  return { range, ...numbers, summary: hostSummary(numbers, range) };
}

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
const visits = (n: number): string => count(n, "visit");

/**
 * The totals as plain text for WhatsApp. Totals only: nothing by area goes to a host in writing. Booking taps come first and are said
 * at 0 too; any other line with nothing to say is left out. The counts are of people per day, added up, so they are called visits.
 */
function hostSummary(numbers: NonNullable<ReturnType<typeof hostNumbers>>, { from, to }: DayRange): string {
  const { host, eventViews, pageViews, reelSeen, reelWatched, openedFromReel, booking, website, instagram, reviews } = numbers;
  const day = (date: string) => formatIstDate(startOfDayIst(date));
  const taps = `Tapped to book: ${count(booking.times, "tap")}${booking.times > 0 ? ` in ${visits(booking.people)}` : ""}`;
  const lines: [number, string][] = [
    [booking.times, taps],
    [eventViews.people, `Your events: opened ${count(eventViews.times, "time")} in ${visits(eventViews.people)}`],
    [pageViews.people, `Your host page: ${visits(pageViews.people)}`],
    [
      reelSeen.people,
      `Your reels: seen in ${visits(reelSeen.people)}, watched in ${reelWatched.people}, event opened in ${openedFromReel.people}`,
    ],
    [numbers.saves, `Events saved: ${count(numbers.saves, "time")}`],
    [numbers.followers, `New followers: ${numbers.followers}`],
    [website.times, `Went to your website: ${count(website.times, "tap")}`],
    [instagram.times, `Went to your Instagram: ${count(instagram.times, "tap")}`],
    [numbers.went, `Said they went: ${numbers.went}`],
    [reviews.count, `Reviews: ${reviews.count}, average ${reviews.average} out of 5`],
  ];
  const said = lines.filter(([n, line]) => n > 0 || line === taps).map(([, line]) => line);
  return [
    `${host.name} on Turnout`,
    from === to ? day(from) : `${day(from)} to ${day(to)}`,
    "",
    ...(lines.some(([n]) => n > 0)
      ? [...said, "", "A visit is one person on one day. A tap opens your booking page or your chat. We can't see who then booked."]
      : ["Nothing to count in these days yet."]),
  ].join("\n");
}

export function getSearches(db: Database, params: URLSearchParams, now: Date) {
  const range = rangeParams(params, now);
  return { range, ...searchNumbers(db, range, textParam(params, "area") ?? null) };
}
