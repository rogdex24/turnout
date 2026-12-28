import type { Point } from "@turnout/contract/geo";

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
