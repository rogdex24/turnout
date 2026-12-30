import type { ApiEvent } from "@turnout/contract/events";
import { gettingHome } from "@turnout/contract/gettingHome";
import { areaLabel } from "./eventList";
import { eventStarted, formatEventDay, formatEventTime, formatEventWhen, parseLocal } from "./eventTime";
import { mapsUrl } from "./externalLink";
import { istDay, istWhen, toIstLocal } from "./planTime";

/** The messages Share can send. */
export type ShareDraft = "plan" | "ask" | "link";
export type WrittenDraft = Exclude<ShareDraft, "link">;

/** What the messages say. Null is a fact we do not have, and the message leaves it out. */
export interface ShareFacts {
  title: string;
  /** The day and time, or the day alone. */
  when: string;
  /** The venue with its area, or the one of the two we know. */
  place: string | null;
  venue: string | null;
  /** A link to the venue's exact point. */
  map: string | null;
  host: string | null;
  ends: string | null;
  /** The metro station near an evening event. */
  station: string | null;
  url: string;
}

/** Only the day is known. Midnight sharp is what a listing prints when it has no time, as in `gettingHome`. */
function dayOnly(event: ApiEvent): boolean {
  const local = parseLocal(event.starts_at_local);
  return event.is_all_day || (local !== null && local.hour === 0 && local.minute === 0);
}

/** On the start's own day only the time is left to say, and with no time to go by there is nothing. */
function endOf(event: ApiEvent): string | null {
  const ends = event.ends_at;
  // An end at or before the start is a mistake in the listing.
  if (ends === null || !(Date.parse(ends) > Date.parse(event.starts_at ?? event.starts_at_local))) return null;
  const sameDay = istDay(ends) === formatEventDay(event.starts_at_local);
  if (dayOnly(event) || !ends.includes("T")) return sameDay ? null : istDay(ends);
  return sameDay ? formatEventTime(toIstLocal(ends) ?? "") : istWhen(ends);
}

/** The facts of an event that is still to come, or null once it is not: then "I'm going" may be untrue and only the link is sent. */
export function shareFacts(event: ApiEvent, url: string, now: number): ShareFacts | null {
  const noTime = dayOnly(event);
  const today = toIstLocal(new Date(now).toISOString())?.slice(0, 10) ?? "";
  if (noTime ? today > event.starts_at_local.slice(0, 10) : eventStarted(event, now)) return null;

  const { name, lat, lng } = event.venue;
  const area = areaLabel(event.venue.area);
  const point = lat !== null && lng !== null ? { lat, lng } : null;
  const named = name !== null && area !== null && !name.toLowerCase().includes(area.toLowerCase());
  return {
    title: event.title,
    when: noTime ? formatEventDay(event.starts_at_local) : formatEventWhen(event.starts_at_local),
    place: named ? `${name}, ${area}` : (name ?? area),
    venue: name ?? area,
    map: point && mapsUrl(point),
    host: event.organiser?.name ?? null,
    ends: endOf(event),
    station: gettingHome({ point, startsAt: event.starts_at, endsAt: event.ends_at, now })?.station?.title ?? null,
    url,
  };
}

/** The two written messages, in the words given, or null when the event is no longer to come. */
export function shareDrafts(
  event: ApiEvent,
  url: string,
  now: number,
  words: Record<WrittenDraft, (facts: ShareFacts) => string>,
): Record<WrittenDraft, string> | null {
  const facts = shareFacts(event, url, now);
  return facts && { plan: words.plan(facts), ask: words.ask(facts) };
}
