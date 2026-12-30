import type { Category } from "../../catalog/category.js";
import type { Occurrence } from "../../catalog/types.js";
import { type FetchLike, USER_AGENT } from "../../utils/http.js";
import { addDaysToDate, DAY_MS, istCalendarDate } from "../../utils/time.js";
import {
  asRecord,
  cleanTitle,
  httpsCover,
  isSourceUrl,
  MAX_DAYS_FROM_NOW,
  MAX_DESCRIPTION_LENGTH,
  readHostName,
  readNumber,
  readString,
} from "./shared.js";

/** Lamakaan's own programme, which it publishes for programs (https://lamakaan.com/llms.txt). data-model.md 6.3. */
export const SOURCE_NAME = "lamakaan";
const FEED_URL = "https://lamakaan.com/events.json";
/** The feed takes 92 days at most. */
const LAST_DAY = 89;
/** From llms.txt. The feed gives the venue's name and address only. */
const LATITUDE = 17.421064;
const LONGITUDE = 78.447424;

export interface LamakaanRawEvent {
  id: string;
  title: string;
  type: string | null;
  description: string | null;
  startsAt: string;
  endsAt: string | null;
  sourceUrl: string;
  imageUrl: string | null;
  venueName: string;
  address: string | null;
  /** Only when Lamakaan itself is the host. Anyone else's name is mostly a private person's, so it is not kept, here or in the archive. */
  organiserName: string | null;
}

/** An instant with its offset, as ISO UTC. A time without one could be read in any zone, so it says nothing. */
function readInstant(value: unknown): string | null {
  const text = readString(value);
  if (!text || !/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/.test(text)) return null;
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

function parseEvent(entry: unknown, venue: { name: string; address: string | null }): LamakaanRawEvent | null {
  const event = asRecord(entry);
  const id = readNumber(event?.id);
  const title = readString(event?.title);
  const sourceUrl = readString(event?.url);
  const startsAt = readInstant(event?.start);
  if (!event || id === null || !title || !sourceUrl || !isSourceUrl(sourceUrl) || !startsAt) return null;

  const endsAt = readInstant(event.end);
  return {
    id: String(id),
    title,
    type: readString(event.type),
    description: readString(event.description)?.slice(0, MAX_DESCRIPTION_LENGTH) ?? null,
    startsAt,
    endsAt: endsAt && endsAt > startsAt ? endsAt : null,
    sourceUrl,
    imageUrl: httpsCover(event.image),
    venueName: venue.name,
    address: venue.address,
    organiserName: readHostName(event.organizer) === venue.name ? venue.name : null,
  };
}

/** Throws when the body is not the feed, or when most of its events cannot be read: an empty list would get the programme delisted. */
export function parseFeed(payload: unknown): LamakaanRawEvent[] {
  const root = asRecord(payload);
  const venue = asRecord(root?.venue);
  const name = readString(venue?.name);
  if (!root || !name || !Array.isArray(root.events)) throw new Error("Lamakaan feed has no venue or no event list");

  const byId = new Map<string, LamakaanRawEvent>();
  let malformed = 0;
  for (const entry of root.events) {
    const event = parseEvent(entry, { name, address: readString(venue?.address) });
    if (event === null) malformed += 1;
    else byId.set(event.id, event);
  }
  if (malformed * 2 > root.events.length) throw new Error(`Lamakaan feed: ${malformed} of ${root.events.length} events cannot be read`);
  return [...byId.values()];
}

/**
 * The kind a host's own label names, first match wins. Hosts type the label by hand. "Open Mic" alone is none of them: here it is
 * poetry and stories as often as jokes. A label that is not here leaves the kind to the title.
 */
const LABEL_KINDS: [RegExp, Category][] = [
  [/\bworkshops?\b/i, "workshop"],
  [/\b(film|movie|documentary|screening)s?\b|\bdocumentaries\b/i, "film"],
  [/\bcomedy\b|\bstand[ -]?up\b/i, "comedy"],
  [/\b(play|drama|dance)s?\b|\b(storytelling|theatre)\b/i, "theatre"],
  [/\b(book launch|meeting|seminar|talk|lecture|discussion|exhibition)s?\b|\bbook launches\b|\bquiz(zes)?\b/i, "community"],
  [/\b(music|qawwali|ghazals?|concerts?)\b/i, "music"],
];

export function toOccurrence(raw: LamakaanRawEvent, now: Date = new Date()): Occurrence | null {
  const daysFromNow = (Date.parse(raw.startsAt) - now.getTime()) / DAY_MS;
  if (daysFromNow < -1 || daysFromNow > MAX_DAYS_FROM_NOW) return null;

  const kind = LABEL_KINDS.find(([label]) => label.test(raw.type ?? ""))?.[1];
  return {
    sourceEventId: raw.id,
    sourceSlotId: istCalendarDate(new Date(raw.startsAt)),
    slug: null,
    title: cleanTitle(raw.title),
    description: raw.description,
    timeKind: "timed",
    startsAt: raw.startsAt,
    endsAt: raw.endsAt,
    venueName: raw.venueName,
    address: raw.address,
    latitude: LATITUDE,
    longitude: LONGITUDE,
    // Our word and not the label: the label's other words mislead ("Photography Book Launch" is no photography class) and would make tags.
    categories: kind ? [kind] : [],
    tags: [],
    // The feed gives no price. The site says that most events are free, which is not a claim about this one.
    priceMin: null,
    isFree: false,
    sourceUrl: raw.sourceUrl,
    imageUrl: raw.imageUrl,
    organiser: raw.organiserName,
  };
}

export interface FetchAllOptions {
  fetchImpl?: FetchLike;
  now?: () => Date;
}

/** One request: today and the 89 days after it, in India. */
export async function fetchAllEvents({ fetchImpl = fetch, now = () => new Date() }: FetchAllOptions = {}): Promise<LamakaanRawEvent[]> {
  const today = istCalendarDate(now());
  const url = `${FEED_URL}?start=${today}&end=${addDaysToDate(today, LAST_DAY)}`;
  const response = await fetchImpl(url, { headers: { accept: "application/json", "user-agent": USER_AGENT } });
  if (!response.ok) throw new Error(`Lamakaan fetch failed ${response.status} ${response.statusText} for ${url}`);
  return parseFeed(await response.json());
}
