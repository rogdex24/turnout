import { type LocationRequest, type LocationResponse, locationResponseSchema, roundCoordinate } from "@turnout/contract/app/location";
import { z } from "zod";
import type { Point } from "../model/distance";
import type { ApiClient } from "./client";
import { type KeyValueStore, locationAnswer, PREF_KEYS } from "./prefs";

export interface LocationPermission {
  status: "granted" | "denied" | "undetermined";
  /** False once the system will not show its question again: only the phone's settings can change it. */
  canAskAgain: boolean;
}

/** Where the phone is, with its own estimate of the error in metres. */
export interface Fix extends Point {
  accuracyM: number | null;
}

/** The phone's location service, while the app is open only. `locationNative.ts` has the real one. */
export interface LocationNative {
  permission(): Promise<LocationPermission>;
  requestPermission(): Promise<LocationPermission>;
  /** The phone's own location switch, which is apart from this app's permission. */
  enabled(): Promise<boolean>;
  /** The place the phone already knows, when it is no older than this. Answers at once. */
  lastKnown(maxAgeMs: number): Promise<Fix | null>;
  /** A new reading. It can take long, or never come. */
  current(): Promise<Fix | null>;
}

export function putLocation(api: ApiClient, body: LocationRequest, maySend: () => Promise<boolean>): Promise<LocationResponse> {
  return api.request({ method: "PUT", path: "/me/location", body, schema: locationResponseSchema, maySend });
}

export function deleteLocation(api: ApiClient): Promise<void> {
  return api.request({ method: "DELETE", path: "/me/location", schema: z.void() }).then(() => undefined);
}

/** A reading worse than this cannot say how far a venue is. The phone is asked for a better one first, and may have none. */
export const USEFUL_ACCURACY_M = 500;

const MINUTE_MS = 60_000;
/** A place this old still says what is near: in city traffic a person has moved about a kilometre at most. */
export const PLACE_MAX_AGE_MS = 2 * MINUTE_MS;
/** How long a new reading may take before we say it was not found. */
export const PLACE_DEADLINE_MS = 10_000;
/** The server is told the place at most this often. */
export const SEND_EVERY_MS = 60 * MINUTE_MS;
/** Kept in place of the time of the last send once the server has been told to forget. */
export const NOTHING_SENT = "none";

/** The place, rounded, in memory only: it is never written to the phone's storage. */
let place: { at: number; fix: Fix } | null = null;
let forgotten = 0;

/** Drops the place and any lookup under way, whose answer would be the last person's. */
export function forgetPlace(): void {
  place = null;
  forgotten += 1;
}

/** Answers whether the member of this moment is still the one signed in. What was begun for one person must not go on for the next. */
export function sameMember(prefs: KeyValueStore): () => boolean {
  const member = prefs.getString(PREF_KEYS.userId);
  return () => prefs.getString(PREF_KEYS.userId) === member;
}

function rounded({ lat, lng, accuracyM }: Fix): Fix {
  // iOS gives a negative number for an error it cannot estimate.
  return { lat: roundCoordinate(lat), lng: roundCoordinate(lng), accuracyM: accuracyM !== null && accuracyM >= 0 ? accuracyM : null };
}

/** Where the phone is, rounded to about 100 metres, or null when it cannot say in time or the person signed out. The caller has checked the permission, and checks it again before it uses the place: a look can take long. */
export async function findPlace(native: LocationNative, now: () => number = Date.now): Promise<Fix | null> {
  if (place !== null && now() - place.at < PLACE_MAX_AGE_MS) return place.fix;
  const before = forgotten;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PLACE_DEADLINE_MS);
  });
  const read = async () => {
    const known = await native.lastKnown(PLACE_MAX_AGE_MS).catch(() => null);
    return known !== null || forgotten !== before ? known : native.current().catch(() => null);
  };
  const fix = await Promise.race([read(), deadline]).finally(() => clearTimeout(timer));
  if (fix === null || forgotten !== before) return null;
  place = { at: now(), fix: rounded(fix) };
  return place.fix;
}

/**
 * Whether we may read the place: this person said yes, the phone allows it, and its location switch is on. The phone's
 * permission alone is not enough, because it stays when one person signs out and the next one signs in.
 */
export async function locationAllowed(prefs: KeyValueStore, native: LocationNative): Promise<boolean> {
  if (locationAnswer(prefs) !== true || !(await native.enabled())) return false;
  // The permission is read last, and this person's yes after it, so that neither is old when this answers.
  return (await native.permission()).status === "granted" && locationAnswer(prefs) === true;
}

export interface SyncParts {
  api: ApiClient;
  prefs: KeyValueStore;
  native: LocationNative;
  now?: () => number;
}

/**
 * Tells the server where the phone is, at most once an hour, and answers with the area when it did. When we may not read the place
 * any more, it tells the server to forget it, once. On a phone that does not know what the server holds (a new install, the last
 * sign-out), a no is sent too, since the server may still hold the place from before. Never asks the person anything.
 */
export async function syncLocation({ api, prefs, native, now = Date.now }: SyncParts): Promise<string | null> {
  if (prefs.getString(PREF_KEYS.userId) === undefined) return null;
  // The person can sign out, and the next one in, during every wait below.
  const same = sameMember(prefs);
  const allowed = await locationAllowed(prefs, native);
  if (!same()) return null;
  const sent = prefs.getString(PREF_KEYS.locationSent);
  if (!allowed) {
    if (sent === NOTHING_SENT) return null;
    await deleteLocation(api);
    if (same()) prefs.set(PREF_KEYS.locationSent, NOTHING_SENT);
    return null;
  }
  if (sent !== undefined && Math.abs(now() - Number(sent)) < SEND_EVERY_MS) return null;
  const fix = await findPlace(native, now);
  // Taken back while the phone looked: the next try has the server forget the place.
  if (fix === null || !same() || !(await locationAllowed(prefs, native)) || !same()) return null;
  // The server can take the place and its answer be lost: until it answers we do not know, so a no after this is sent.
  prefs.remove(PREF_KEYS.locationSent);
  const { area } = await putLocation(api, fix, () => locationAllowed(prefs, native));
  if (!same()) return null;
  prefs.set(PREF_KEYS.locationSent, String(now()));
  return area;
}
