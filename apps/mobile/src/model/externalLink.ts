import type { ApiEvent } from "@turnout/contract/events";
import type { Point } from "@turnout/contract/geo";
import { areaLabel } from "./eventList";
import { toIstLocal } from "./planTime";

/**
 * An address from the server (a ticket page, a listing) that is safe to hand to the browser: http or https only. Anything else,
 * such as a script, an intent or another app's scheme, is dropped, so a bad row in the catalogue cannot open a different app.
 */
export function safeWebUrl(value: string | null | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? text : null;
  } catch {
    return null;
  }
}

/** The keyless Google Maps link on a point, which every phone can open (https://developers.google.com/maps/documentation/urls/get-started). */
export function mapsUrl({ lat, lng }: Point): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

/**
 * The link that opens the phone's own map app on a named point: `geo:` on Android, where the person's chosen app answers, and Apple's
 * map link on iPhone, which has no handler for `geo:`.
 */
export function mapAppUrl({ lat, lng }: Point, label: string, os: string): string {
  const at = `${lat},${lng}`;
  // The label stands in brackets in a geo link, so it can hold none of its own.
  if (os === "android") return `geo:${at}?q=${at}(${encodeURIComponent(label.replace(/[()]/g, " ").replace(/\s+/g, " ").trim())})`;
  return `https://maps.apple.com/?ll=${at}&q=${encodeURIComponent(label)}`;
}

/**
 * The link that offers an event with a clock time to the phone's calendar. Android gets Google Calendar's own form, filled in, which
 * keeps nothing until the person saves it. iPhone gets the site's calendar file, which Safari shows with an Add button.
 */
export function calendarUrl(event: Pick<ApiEvent, "title" | "url" | "starts_at_local" | "ends_at" | "venue">, os: string): string {
  if (os !== "android") return `${event.url}.ics`;
  const start = Date.parse(event.starts_at_local);
  const end = Date.parse(event.ends_at ?? "");
  // The form takes no start without an end. An hour stands in for one we do not have, and no screen of ours says it.
  const until = end > start ? end : start + 3_600_000;
  const local = (at: number) => `${(toIstLocal(new Date(at).toISOString()) ?? "").replace(/[-:]/g, "")}00`;
  const area = areaLabel(event.venue.area);
  const fields = {
    text: event.title,
    dates: `${local(start)}/${local(until)}`,
    ctz: "Asia/Kolkata",
    location: [event.venue.name, area, "Hyderabad"].filter(Boolean).join(", "),
    details: event.url,
  };
  const query = Object.entries(fields).map(([key, value]) => `${key}=${encodeURIComponent(value)}`);
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&${query.join("&")}`;
}
