import { type LocationRequest, type LocationResponse, locationResponseSchema, roundCoordinate } from "@turnout/contract/app/location";
import { z } from "zod";
import type { Point } from "../model/distance";
import type { ApiClient } from "./client";
import { type KeyValueStore, locationAsked, PREF_KEYS } from "./prefs";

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

export function putLocation(api: ApiClient, body: LocationRequest): Promise<LocationResponse> {
  return api.request({ method: "PUT", path: "/me/location", body, schema: locationResponseSchema });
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

export function forgetPlace(): void {
  place = null;
}

function rounded({ lat, lng, accuracyM }: Fix): Fix {
  // iOS gives a negative number for an error it cannot estimate.
  return { lat: roundCoordinate(lat), lng: roundCoordinate(lng), accuracyM: accuracyM !== null && accuracyM >= 0 ? accuracyM : null };
}

/** Where the phone is, rounded to about 100 metres, or null when it cannot say in time. The caller has checked the permission. */
export async function findPlace(native: LocationNative, now: () => number = Date.now): Promise<Fix | null> {
  if (place !== null && now() - place.at < PLACE_MAX_AGE_MS) return place.fix;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PLACE_DEADLINE_MS);
  });
  const read = async () => (await native.lastKnown(PLACE_MAX_AGE_MS).catch(() => null)) ?? (await native.current().catch(() => null));
  const fix = await Promise.race([read(), deadline]).finally(() => clearTimeout(timer));
  if (fix === null) return null;
  place = { at: now(), fix: rounded(fix) };
  return place.fix;
}

/**
 * Whether we may read the place: this person was asked, the phone allows it, and its location switch is on. The phone's
 * permission alone is not enough, because it stays when one person signs out and the next one signs in.
 */
export async function locationAllowed(prefs: KeyValueStore, native: LocationNative): Promise<boolean> {
  if (!locationAsked(prefs)) return false;
  return (await native.permission()).status === "granted" && (await native.enabled());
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
  const member = prefs.getString(PREF_KEYS.userId);
  if (member === undefined) return null;
  // The person can sign out, and the next one in, while a call is on its way. What it did says nothing about the next person.
  const remember = (sent: string) => {
    if (prefs.getString(PREF_KEYS.userId) === member) prefs.set(PREF_KEYS.locationSent, sent);
  };
  const sent = prefs.getString(PREF_KEYS.locationSent);
  if (!(await locationAllowed(prefs, native))) {
    if (sent === NOTHING_SENT) return null;
    await deleteLocation(api);
    remember(NOTHING_SENT);
    return null;
  }
  if (sent !== undefined && Math.abs(now() - Number(sent)) < SEND_EVERY_MS) return null;
  const fix = await findPlace(native, now);
  if (fix === null) return null;
  const { area } = await putLocation(api, fix);
  remember(String(now()));
  return prefs.getString(PREF_KEYS.userId) === member ? area : null;
}
