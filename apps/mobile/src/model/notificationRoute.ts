import { type NoticeKind, type PushPayload, pushPayloadSchema } from "@turnout/contract/app/notices";
import { z } from "zod";

/**
 * What a notification tap is allowed to open. The payload names a kind, never a path, and each kind maps to a fixed route here, so
 * nothing a sender writes can open a screen that is not in this list.
 */
const HOME = "/";

/**
 * The `noticeId` of a reminder to leave, which this phone gives by itself. No event of ours says that it was
 * tapped, because that would tell when someone leaves. The page it opens counts as any look at a saved event, never as one from a notice.
 */
export const LEAVE_NOTICE = "leave-time";

/** The contract's payload shape without its `strict`: the push service adds fields of its own, which are dropped and never read. */
const readablePayload = z.object(pushPayloadSchema.shape);

/** The payload of a push or a notification response, or null when it is not one of ours. */
export function parsePushData(data: unknown): PushPayload | null {
  const parsed = readablePayload.safeParse(data);
  return parsed.success ? parsed.data : null;
}

// The same id rule as an event link (`linking.ts`): letters, digits, `_` and `-`, so nothing in the payload can add a path segment.
const EVENT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

/** The guide kinds, each with the event screen it opens, which counts the view as coming from a notice. Every other kind belongs to the parked go-together screens and opens Home. */
const EVENT_ROUTES: Partial<Record<NoticeKind, (eventId: string) => string>> = {
  event_reminder: (id) => `/event/${id}?from=notice`,
  new_date_from_followed: (id) => `/event/${id}?from=notice`,
  host_reply: (id) => `/event/${id}?from=notice`,
  // `changed`: what the phone holds of the event is old, so the page waits for the news.
  event_changed: (id) => `/event/${id}?from=notice&changed=1`,
  event_called_off: (id) => `/event/${id}?from=notice&changed=1`,
  review_request: (id) => `/event/${id}/review`,
};

/** The screen a tapped push opens. A guide kind without a usable event id opens Home. */
export function routeForNotice({
  kind,
  eventId,
  noticeId,
}: Pick<PushPayload, "kind" | "eventId"> & Partial<Pick<PushPayload, "noticeId">>): string {
  const route = EVENT_ROUTES[kind];
  if (route === undefined || eventId == null || !EVENT_ID.test(eventId)) return HOME;
  return noticeId === LEAVE_NOTICE ? `/event/${eventId}?from=saved` : route(eventId);
}

/** The route for push data that failed to parse (a kind this build does not know, or a payload that is not ours). */
export const UNKNOWN_PUSH_ROUTE = HOME;
