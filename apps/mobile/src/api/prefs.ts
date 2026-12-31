import { z } from "zod";
import { type Kept, PRICES } from "../model/homeFilters";
import { ASK_LANGUAGES, type AskLanguage } from "../model/shareDrafts";

/** Small facts that are not secret: the welcome cards were seen, which notice version this phone accepted, whose cache this is. */
export interface KeyValueStore {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): unknown;
  /** Every key, for the wipe at sign-out and after deletion. */
  clearAll(): void;
}

export const PREF_KEYS = {
  welcomeSeen: "welcomeSeen",
  acceptedNotice: "acceptedNotice",
  userId: "userId",
  /**
   * The answer to sharing usage data: "1" yes, "0" no. No value means the person was not asked yet. An answer under the earlier key,
   * "analyticsConsent", was given to a wording that did not name recordings, so it is not read.
   */
  usageConsent: "usageConsent",
  /**
   * The answer to using their location: "1" yes, "0" no. No value means the person was not asked yet. The phone's own permission is
   * apart from it, and per app: it says nothing about the next person who signs in.
   */
  locationAnswer: "locationAnswer",
  /** When the server was last given this phone's place, in ms, or "none" when it holds nothing. No value means we do not know. */
  locationSent: "locationSent",
  /** The areas and the price Home was last filtered by, as JSON. Never Near me. Gone at sign-out with the rest. */
  homeKept: "homeKept",
  /** When the person said they will leave, by event, as JSON (`leaveTimes.ts`). It never leaves this phone. */
  leaveTimes: "leaveTimes",
  /** The language "Ask someone along" was last written in. Gone at sign-out with the rest. */
  askLanguage: "askLanguage",
  goExplained: "goExplained",
  ticketAsked: "ticketAsked",
  /** The push token this phone gave the server and the device id it got back, for the member who was signed in. */
  pushDevice: "pushDevice",
} as const;

export function memoryKv(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getString: (key) => map.get(key),
    set: (key, value) => void map.set(key, value),
    remove: (key) => map.delete(key),
    clearAll: () => map.clear(),
  };
}

export function welcomeSeen(prefs: KeyValueStore): boolean {
  return prefs.getString(PREF_KEYS.welcomeSeen) === "1";
}

export function acceptedNotice(prefs: KeyValueStore): string | null {
  return prefs.getString(PREF_KEYS.acceptedNotice) ?? null;
}

/** What the person said about sharing usage data, or null while they have not been asked. */
export function usageAnswer(prefs: KeyValueStore): boolean | null {
  const value = prefs.getString(PREF_KEYS.usageConsent);
  return value === undefined ? null : value === "1";
}

/** What the person said about using their location, or null while they have not been asked. */
export function locationAnswer(prefs: KeyValueStore): boolean | null {
  const value = prefs.getString(PREF_KEYS.locationAnswer);
  return value === undefined ? null : value === "1";
}

const homeKeptSchema = z.object({ areas: z.array(z.string()), price: z.enum(PRICES) });

/** What Home remembers between days. Anything it cannot read counts as nothing kept. */
export function homeKept(prefs: KeyValueStore): Kept {
  try {
    return homeKeptSchema.parse(JSON.parse(prefs.getString(PREF_KEYS.homeKept) ?? ""));
  } catch {
    return { areas: [], price: "any" };
  }
}

export function keepHome(prefs: KeyValueStore, { areas, price }: Kept): void {
  prefs.set(PREF_KEYS.homeKept, JSON.stringify({ areas, price }));
}

/** The language of the question in Share. English until the person picks another, and for a value this app does not know. */
export function askLanguage(prefs: KeyValueStore): AskLanguage {
  const kept = prefs.getString(PREF_KEYS.askLanguage);
  return ASK_LANGUAGES.find((language) => language === kept) ?? "en";
}

export function keepAskLanguage(prefs: KeyValueStore, language: AskLanguage): void {
  prefs.set(PREF_KEYS.askLanguage, language);
}

/** "Share usage data" is off until the person turns it on: no value means no. */
export function analyticsConsent(prefs: KeyValueStore): boolean {
  return usageAnswer(prefs) === true;
}

export function setAnalyticsConsent(prefs: KeyValueStore, on: boolean): void {
  prefs.set(PREF_KEYS.usageConsent, on ? "1" : "0");
}

/** The one sentence about how groups work is shown the first time a person goes with a group, then left out. */
export function goExplained(prefs: KeyValueStore): boolean {
  return prefs.getString(PREF_KEYS.goExplained) === "1";
}

export function markGoExplained(prefs: KeyValueStore): void {
  prefs.set(PREF_KEYS.goExplained, "1");
}

/** The notification question is asked once, after the first ticket goes up, whatever the answer. */
export function ticketAsked(prefs: KeyValueStore): boolean {
  return prefs.getString(PREF_KEYS.ticketAsked) === "1";
}

export function markTicketAsked(prefs: KeyValueStore): void {
  prefs.set(PREF_KEYS.ticketAsked, "1");
}

/** The "group confirmed" buzz and animation play once per plan, the first time the person sees that state. */
export function confirmedPlayed(prefs: KeyValueStore, planId: string): boolean {
  return prefs.getString(`confirmedPlayed:${planId}`) === "1";
}

export function markConfirmedPlayed(prefs: KeyValueStore, planId: string): void {
  prefs.set(`confirmedPlayed:${planId}`, "1");
}
