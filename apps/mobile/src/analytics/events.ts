import type { NoticeKind } from "@turnout/contract/app/notices";
import type { AppViewSource } from "@turnout/contract/app/stats";
import type { EditionKind } from "@turnout/contract/editions";
import type { OnboardingStep } from "../model/gates";
import type { AskLanguage, ShareDraft } from "../model/shareDrafts";
import { scrubText } from "./scrub";

/**
 * Every analytics event the app itself sends, with its properties. PostHog adds app opens, `$screen` and taps on its own
 * (`posthog.ts`). A property here is an id of an event, a host or a reel, a count, a flag, a fixed word, or what was typed in the
 * search box. It is never a place, a handle or a person. A null is left out of what is sent.
 */
export interface EventProps {
  event_viewed: { event_id: string; host_id: string | null; from: AppViewSource };
  /** The booking link was opened, or the host's WhatsApp or Instagram when there is no booking page. */
  book_tapped: { event_id: string; host_id: string | null; from: AppViewSource };
  /** `saved` false is an unsave. */
  event_saved: { event_id: string; saved: boolean };
  host_followed: { host_id: string; followed: boolean };
  review_posted: { event_id: string; rating: number };
  /** "I'm going alone" marked (`going` true) or taken back, with whether the host may know the first name. */
  going_alone_set: { event_id: string; going: boolean; tell_host: boolean };
  /** "I'm coming" to an event with no booking page, or taken back (`coming` false), with whether the host may have the details. */
  coming_set: { event_id: string; coming: boolean; shared: boolean };
  /** A time to leave was set on this phone, or taken back (`set` false). Never which time, nor for which event. */
  leave_time_set: { set: boolean };
  /** The share sheet was completed (Android always reports completed). `draft` is which message it began as, never its words, and `named` whether its link opens as an invite with a name, never which. `language` is what the question began in, and null for the other two. */
  event_shared: { event_id: string; draft: ShareDraft; named: boolean; language: AskLanguage | null };
  host_shared: { host_id: string };
  /** An edition of picks came on screen. `slug` is its public address. */
  edition_opened: { slug: string; kind: EditionKind };
  /** The passport came on screen, and an evening was taken out of it. Never which, whose or how many. */
  passport_opened: Record<never, never>;
  stamp_removed: Record<never, never>;
  /** One finished search. `results` counts exact matches, `opened` is whether a result was opened. */
  searched: { text: string; results: number; opened: boolean };
  /**
   * One visit to a reel. `position` is its place in the feed (1 is the first), `seconds` how long the video played. `started` false is a video that
   * never played, which is not a skip. `exit` is where the person went: another reel, the event beside it, or out of the tab or the app.
   */
  reel_viewed: {
    reel_id: string;
    event_id: string;
    host_id: string | null;
    position: number;
    seconds: number;
    started: boolean;
    exit: "next" | "back" | "event" | "left";
  };
  reel_saved: { reel_id: string; event_id: string; saved: boolean };
  /** The names of the filters in use, joined with commas, never their values. `results` is how many events match. */
  filters_used: { filters: string; results: number };
  host_link_opened: { host_id: string; link: "website" | "instagram" };
  /** Steps before the usage question come before any yes, so only a person who had already said yes sends those. */
  onboarding_step_done: { step: Exclude<OnboardingStep, "done"> };
  notification_opened: { kind: NoticeKind };
  /** The answer to the phone's own notification question. */
  push_answered: { allowed: boolean };
  /** The answer to the phone's own location question. The place itself is never on an event. */
  location_answered: { allowed: boolean };
}

export type EventName = keyof EventProps;

/** The property names each event may carry. `safeProps` sends only these. */
export const EVENT_KEYS: { [N in EventName]: readonly (keyof EventProps[N] & string)[] } = {
  event_viewed: ["event_id", "host_id", "from"],
  book_tapped: ["event_id", "host_id", "from"],
  event_saved: ["event_id", "saved"],
  host_followed: ["host_id", "followed"],
  review_posted: ["event_id", "rating"],
  going_alone_set: ["event_id", "going", "tell_host"],
  coming_set: ["event_id", "coming", "shared"],
  leave_time_set: ["set"],
  event_shared: ["event_id", "draft", "named", "language"],
  host_shared: ["host_id"],
  edition_opened: ["slug", "kind"],
  passport_opened: [],
  stamp_removed: [],
  searched: ["text", "results", "opened"],
  reel_viewed: ["reel_id", "event_id", "host_id", "position", "seconds", "started", "exit"],
  reel_saved: ["reel_id", "event_id", "saved"],
  filters_used: ["filters", "results"],
  host_link_opened: ["host_id", "link"],
  onboarding_step_done: ["step"],
  notification_opened: ["kind"],
  push_answered: ["allowed"],
  location_answered: ["allowed"],
};

/** Words that mark a property as a place, a handle or a person. A key is split into words at `_`, `-`, `.` and capitals, then checked. */
const FORBIDDEN_WORDS = new Set([
  "location",
  "lat",
  "lng",
  "lon",
  "latitude",
  "longitude",
  "geo",
  "gps",
  "coords",
  "coordinates",
  "address",
  "area",
  "city",
  "handle",
  "username",
  "user",
  "userid",
  "person",
  "personid",
  "distinct",
  "distinctid",
  "phone",
  "email",
  "name",
]);

function words(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** The first property name (with its path, for a nested object) that looks like a place, a handle or a person, or null. */
export function forbiddenKey(props: Record<string, unknown>, path = ""): string | null {
  for (const [key, value] of Object.entries(props)) {
    const here = path === "" ? key : `${path}.${key}`;
    if (words(key).some((word) => FORBIDDEN_WORDS.has(word))) return here;
    if (typeof value === "object" && value !== null) {
      const inner = forbiddenKey(value as Record<string, unknown>, here);
      if (inner !== null) return inner;
    }
  }
  return null;
}

export type SafeProps = Record<string, string | number | boolean>;

/** The properties to send: only the declared ones that have a value, strings scrubbed. Null when a forbidden key is present, so the whole event is dropped. */
export function safeProps<N extends EventName>(name: N, props: EventProps[N]): SafeProps | null {
  if (forbiddenKey(props) !== null) return null;
  const out: SafeProps = {};
  for (const key of EVENT_KEYS[name]) {
    const value: unknown = props[key as keyof typeof props];
    if (typeof value === "string") out[key] = scrubText(value);
    else if (typeof value === "number" || typeof value === "boolean") out[key] = value;
  }
  return out;
}
