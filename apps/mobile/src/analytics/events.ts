import { scrubText } from "./scrub";

/**
 * Every analytics event the app may send, with its properties. Nothing else is captured: no autocapture, no screen text, no
 * recordings. A property here is an id of an event or a host, a count or a flag, never a place, a handle or a person.
 */
export interface EventProps {
  app_opened: Record<string, never>;
  event_viewed: { event_id: string };
  /** The booking link was opened, or the host's WhatsApp or Instagram when there is no booking page. */
  book_tapped: { event_id: string };
  /** `saved` false is an unsave. */
  event_saved: { event_id: string; saved: boolean };
  host_followed: { host_id: string; followed: boolean };
  review_posted: { event_id: string; rating: number };
  /** "I'm going alone" marked (`going` true) or taken back, with whether the host may know the first name. */
  going_alone_set: { event_id: string; going: boolean; tell_host: boolean };
  /** "I'm coming" to an event with no booking page, or taken back (`coming` false), with whether the host may have the details. */
  coming_set: { event_id: string; coming: boolean; shared: boolean };
  /** The share sheet was completed (Android always reports completed). */
  event_shared: { event_id: string };
  host_shared: { host_id: string };
}

export type EventName = keyof EventProps;

/** The property names each event may carry. `safeProps` sends only these. */
export const EVENT_KEYS: { [N in EventName]: readonly (keyof EventProps[N] & string)[] } = {
  app_opened: [],
  event_viewed: ["event_id"],
  book_tapped: ["event_id"],
  event_saved: ["event_id", "saved"],
  host_followed: ["host_id", "followed"],
  review_posted: ["event_id", "rating"],
  going_alone_set: ["event_id", "going", "tell_host"],
  coming_set: ["event_id", "coming", "shared"],
  event_shared: ["event_id"],
  host_shared: ["host_id"],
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

/** The properties to send: only the declared ones, strings scrubbed. Null when a forbidden key is present, so the whole event is dropped. */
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
