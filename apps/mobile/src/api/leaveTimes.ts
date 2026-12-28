import type { QueryClient } from "@tanstack/react-query";
import type { BookingResponse, SavedEventsResponse } from "@turnout/contract/app/activity";
import type { GoingAloneResponse } from "@turnout/contract/app/goingAlone";
import type { RsvpResponse } from "@turnout/contract/app/rsvp";
import type { ApiEvent, ApiEventDetail } from "@turnout/contract/events";
import { z } from "zod";
import { leave as copy } from "../copy/leave";
import { isApiError } from "../model/apiError";
import { areaLabel } from "../model/eventList";
import { LEAVE_STEP, type Leave, leaveHolds, leaveStart } from "../model/leaveTime";
import { istTime, toIstLocal } from "../model/planTime";
import { isSaved, savesQuery } from "./activity";
import { bookingQuery } from "./booking";
import type { ApiClient } from "./client";
import { eventDetailQuery } from "./events";
import { goingAloneQuery } from "./goingAlone";
import { queryKeys } from "./keys";
import type { PushPermission } from "./notifications";
import { type KeyValueStore, PREF_KEYS } from "./prefs";
import { rsvpQuery } from "./rsvp";

/**
 * When this person said they will leave, by event, and the reminders the phone holds for it. Both stay on this phone: no request, no
 * usage event and no log line carries a time.
 */

const storedSchema = z.record(z.string(), z.object({ start: z.number(), at: z.number() }));

/** The stored text, the same string while nothing changed, for a screen that follows it. */
export const leaveTimesText = (prefs: KeyValueStore): string | undefined => prefs.getString(PREF_KEYS.leaveTimes);

export function readLeaveTimes(text: string | undefined): Record<string, Leave> {
  try {
    return storedSchema.parse(JSON.parse(text ?? "{}"));
  } catch {
    return {};
  }
}

const leaveTimes = (prefs: KeyValueStore) => readLeaveTimes(leaveTimesText(prefs));

const listeners = new Set<() => void>();

export function onLeaveTimes(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** `leave` null takes the time back. */
export function setLeaveTime(prefs: KeyValueStore, eventId: string, leave: Leave | null): void {
  const { [eventId]: before, ...rest } = leaveTimes(prefs);
  if (leave === null && before === undefined) return;
  const next = leave === null ? rest : { ...rest, [eventId]: leave };
  if (Object.keys(next).length === 0) prefs.remove(PREF_KEYS.leaveTimes);
  else prefs.set(PREF_KEYS.leaveTimes, JSON.stringify(next));
  for (const listener of listeners) listener();
}

/** A reminder the phone holds, or is asked to hold. */
export interface Reminder {
  eventId: string;
  at: number;
  title: string;
  body: string;
}

/** The phone's own scheduled notifications. Every one of them is a reminder to leave. */
export interface ReminderNative {
  permission(): Promise<PushPermission>;
  scheduled(): Promise<Reminder[]>;
  schedule(reminder: Reminder): Promise<void>;
  cancel(eventId: string): Promise<void>;
}

/** What makes someone's plan for an event. Undefined where the answer is not in yet. */
export interface PlanReads {
  saves: SavedEventsResponse | undefined;
  alone: GoingAloneResponse | undefined;
  booking: BookingResponse | undefined;
  rsvp: RsvpResponse | undefined;
}

/** Whether the person plans to go. Undefined while a missing answer could still say yes. */
export function hasPlan(eventId: string, { saves, alone, booking, rsvp }: PlanReads): boolean | undefined {
  if (isSaved(saves, eventId) || alone?.goingAlone || booking?.state === "booked" || rsvp?.rsvp) return true;
  return saves && alone && booking && rsvp ? false : undefined;
}

interface Known {
  title: string;
  start: number | null;
  venue: string | null;
}

const place = (name: string | null | undefined, area: string | undefined) => name ?? (area ? areaLabel(area) : null);
const ofEvent = (event: ApiEvent, leave: Leave): Known => ({
  title: event.title,
  start: leaveStart(event, leave),
  venue: place(event.venue.name, event.venue.area),
});

/** The newest this phone has heard of an event, from its page, Saved and Home. Null when it holds nothing. */
function latest(queryClient: QueryClient, eventId: string, leave: Leave): Known | "gone" | null {
  let best: { heard: number; known: Known | "gone" } | null = null;
  const hear = (heard: number, known: Known | "gone") => {
    if (best === null || heard > best.heard) best = { heard, known };
  };
  // A page opened from a link is held under its slug.
  for (const { queryKey, state } of queryClient.getQueryCache().findAll({ queryKey: queryKeys.eventDetails() })) {
    const event = state.data as ApiEventDetail | undefined;
    if (event?.id !== eventId && queryKey[2] !== eventId) continue;
    if (event) hear(state.dataUpdatedAt, event.status === "called_off" ? "gone" : ofEvent(event, leave));
    if (isApiError(state.error) && state.error.kind === "not_found") hear(state.errorUpdatedAt, "gone");
  }
  const saves = queryClient.getQueryState<SavedEventsResponse>(queryKeys.saves());
  const saved = saves?.data?.saves.find((entry) => entry.eventId === eventId);
  if (saves && saved) {
    const starts = {
      is_all_day: saved.isAllDay,
      starts_at: saved.startsAt,
      starts_at_local: toIstLocal(saved.startsAt) ?? "",
      ends_at: null,
    };
    hear(saves.dataUpdatedAt, { title: saved.title, start: leaveStart(starts, leave), venue: place(saved.venueName, saved.area) });
  }
  if (saves?.data?.gone?.some((entry) => entry.eventId === eventId)) hear(saves.dataUpdatedAt, "gone");
  const home = queryClient.getQueryState<ApiEvent[]>(queryKeys.eventsHome());
  const listed = home?.data?.find((event) => event.id === eventId);
  if (home && listed) hear(home.dataUpdatedAt, ofEvent(listed, leave));
  return best === null ? null : (best as { known: Known | "gone" }).known;
}

function reminderFor(eventId: string, { title, start, venue }: Known & { start: number }, { at }: Leave): Reminder {
  const { bodies } = copy.reminder;
  const body = bodies[(at / LEAVE_STEP) % bodies.length] ?? bodies[0];
  const time = (ms: number) => istTime(new Date(ms).toISOString());
  return { eventId, at, title: copy.reminder.title(title), body: body({ leaves: time(at), starts: time(start), venue }) };
}

/** Saved or Home says that the start moved. The page goes by its own answer, so one that still has the old start is read again. */
function readPageAgain(queryClient: QueryClient, eventId: string, leave: Leave): void {
  void queryClient.invalidateQueries({
    queryKey: queryKeys.eventDetails(),
    predicate: ({ state }) => {
      const event = state.data as ApiEventDetail | undefined;
      if (event?.id !== eventId || state.isInvalidated) return false;
      const start = leaveStart(event, leave);
      return start !== null && leaveHolds(leave, start);
    },
  });
}

const same = (a: Reminder, b: Reminder) => a.at === b.at && a.title === b.title && a.body === b.body;

export interface LeaveParts {
  api: ApiClient;
  prefs: KeyValueStore;
  queryClient: QueryClient;
}

/** Asks the server again about each event with a time set, so an app that is only opened hears of a change. A failure is silent. */
export function checkLeaveEvents({ api, prefs, queryClient }: LeaveParts): void {
  const ids = Object.keys(leaveTimes(prefs));
  if (ids.length === 0) return;
  void queryClient.prefetchQuery(savesQuery(api));
  for (const id of ids) void queryClient.prefetchQuery(eventDetailQuery(api, id));
}

/**
 * The server answers the id of an event it merged into another with that other, and moves the plans there, so the time goes along.
 * shortcut: the plans follow on the server's next pass, about 30 seconds; a phone that reads Saved again in between drops the time.
 */
function followMerged({ prefs, queryClient }: LeaveParts): void {
  for (const [id, leave] of Object.entries(leaveTimes(prefs))) {
    const into = queryClient.getQueryData<ApiEventDetail>(queryKeys.eventDetail(id))?.id;
    if (into === undefined || into === id) continue;
    if (!leaveTimes(prefs)[into]) setLeaveTime(prefs, into, leave);
    setLeaveTime(prefs, id, null);
    void queryClient.invalidateQueries({ queryKey: queryKeys.saves() });
  }
}

/**
 * Makes the phone's reminders agree with what is stored and with the newest this phone has heard. A time goes when the event has begun,
 * is called off or gone, or the plan for it is taken back. A start that moved so little that nobody is told keeps it, and the reminder
 * says the new start. One set for another start stays stored without a reminder, so the event page can say that the start changed. A
 * reminder nothing explains is cancelled, whoever left it.
 */
export async function syncLeaveReminders({ api, prefs, queryClient }: LeaveParts, native: ReminderNative, now: number): Promise<void> {
  followMerged({ api, prefs, queryClient });
  // Marked old, Saved can still say yes but not no.
  const savesOld = queryClient.getQueryState(queryKeys.saves())?.isInvalidated === true;
  /** Null keeps what the phone has: nothing is known here to write it from. */
  const wanted = new Map<string, Reminder | null>();
  for (const [id, leave] of Object.entries(leaveTimes(prefs))) {
    const known = latest(queryClient, id, leave);
    if (leave.start <= now || known === "gone") {
      setLeaveTime(prefs, id, null);
      continue;
    }
    const reads: PlanReads = {
      saves: queryClient.getQueryData(queryKeys.saves()),
      alone: queryClient.getQueryData(queryKeys.goingAlone(id)),
      booking: queryClient.getQueryData(queryKeys.booking(id)),
      rsvp: queryClient.getQueryData(queryKeys.rsvp(id)),
    };
    const planned = hasPlan(id, reads);
    if (planned === false && !savesOld) {
      // An unsave the server refuses is undone, and then the time is still wanted.
      if (queryClient.isMutating() === 0) setLeaveTime(prefs, id, null);
      continue;
    }
    if (planned === undefined && reads.saves) {
      if (!reads.alone) void queryClient.prefetchQuery(goingAloneQuery(api, id));
      if (!reads.booking) void queryClient.prefetchQuery(bookingQuery(api, id));
      if (!reads.rsvp) void queryClient.prefetchQuery(rsvpQuery(api, id));
    }
    const start = known?.start ?? null;
    if (known === null) wanted.set(id, null);
    else if (start !== null && leaveHolds(leave, start)) wanted.set(id, reminderFor(id, { ...known, start }, leave));
    else readPageAgain(queryClient, id, leave);
  }

  const held = new Map((await native.scheduled()).map((reminder) => [reminder.eventId, reminder]));
  for (const [id, reminder] of held) {
    const want = wanted.get(id);
    if (want === undefined || (want && !same(want, reminder))) await native.cancel(id);
  }
  const missing = [...wanted.values()].filter((want) => {
    const has = want && held.get(want.eventId);
    return want !== null && want.at > now && !(has && same(want, has));
  });
  if (missing.length === 0 || (await native.permission()).status !== "granted") return;
  for (const want of missing) {
    // Taken back, or signed out, while the phone answered.
    if (want && leaveTimes(prefs)[want.eventId]?.at === want.at) await native.schedule(want);
  }
}
