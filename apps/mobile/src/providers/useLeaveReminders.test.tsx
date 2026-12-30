import { act, render, waitFor } from "@testing-library/react-native";
import type { EventListResponse } from "@turnout/contract/events";
import { AppState, type AppStateStatus } from "react-native";
import { savedFromEvent } from "@/api/activity";
import { eventDetailFixture } from "@/api/eventFixtures";
import { queryKeys } from "@/api/keys";
import { leaveTimesText, type Reminder, type ReminderNative, readLeaveTimes, setLeaveTime } from "@/api/leaveTimes";
import { permissionChanged } from "@/api/notifications";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { AppProviders } from "./AppProviders";
import { createTestApp, meFixture, type TestApp } from "./testing";
import { useLeaveReminders } from "./useLeaveReminders";

const HOUR = 3_600_000;
/** 8 PM in India, tomorrow, on the real clock. */
const START = Math.floor((Date.now() + 24 * HOUR + 5.5 * HOUR) / (24 * HOUR)) * 24 * HOUR + 14.5 * HOUR;
const AT = START - 45 * 60_000;
const local = (ms: number) => `${new Date(ms + 5.5 * HOUR).toISOString().slice(0, 19)}+05:30`;
const starts = (ms: number) => ({ starts_at_local: local(ms), starts_at: new Date(ms).toISOString() });
const event = (over: Parameters<typeof eventDetailFixture>[0] = {}) => eventDetailFixture({ ...starts(START), ...over });
const saved = (of = event()) => savedFromEvent(of, "2026-10-28T10:00:00.000Z");
const ID = event().id;
const DETAIL = `GET /api/events/${ID}`;
const TITLE = "Time to leave for The Monsoon Theory";

function phone(held: Reminder[] = [], allowed = true) {
  const map = new Map(held.map((reminder) => [reminder.eventId, reminder]));
  const access = { allowed };
  const native = {
    permission: jest.fn(async () => ({ status: access.allowed ? ("granted" as const) : ("denied" as const), canAskAgain: false })),
    scheduled: jest.fn(async () => [...map.values()]),
    schedule: jest.fn(async (reminder: Reminder) => void map.set(reminder.eventId, reminder)),
    cancel: jest.fn(async (id: string) => void map.delete(id)),
  } satisfies ReminderNative;
  return { native, access, held: () => [...map.values()] };
}

function Probe({ native }: { native: ReminderNative }) {
  useLeaveReminders(native);
  return null;
}

async function start(
  native: ReminderNative,
  {
    routes = {},
    stored = true,
    signedIn = true,
  }: { routes?: Record<string, RouteReply | RouteReply[]>; stored?: boolean; signedIn?: boolean } = {},
): Promise<TestApp> {
  const app = await createTestApp({
    me: signedIn ? meFixture() : undefined,
    routes: {
      [DETAIL]: json(200, event()),
      "GET /saves": json(200, { saves: [saved()] }),
      [`GET /events/${ID}/going-alone`]: json(200, { goingAlone: null }),
      [`GET /events/${ID}/booking`]: json(200, { state: "none" }),
      [`GET /events/${ID}/rsvp`]: json(200, { rsvp: null }),
      ...routes,
    },
  });
  if (stored) setLeaveTime(app.prefs, ID, { start: START, at: AT });
  await render(
    <AppProviders deps={app.deps}>
      <Probe native={native} />
    </AppProviders>,
  );
  return app;
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 80)));

afterEach(clearTestClients);

it("schedules a reminder in plain words that a locked phone may show, once", async () => {
  const { native, held } = phone();
  const app = await start(native);
  await waitFor(() => expect(held()).toHaveLength(1));
  expect(held()[0]).toMatchObject({ eventId: ID, at: AT, title: TITLE });
  expect(held()[0]?.body).toMatch(/^You said 7:15 PM, for the 8:00 PM start at Phoenix Arena\. /);
  expect(JSON.stringify(held())).not.toMatch(/alone/i);
  await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.saves() }));
  await settle();
  expect(native.schedule).toHaveBeenCalledTimes(1);
});

it("cancels at start what nothing stored explains, signed in or not", async () => {
  const left: Reminder = { eventId: "someone-elses", at: AT, title: "x", body: "y" };
  for (const signedIn of [true, false]) {
    const { native, held } = phone([left]);
    await start(native, { stored: false, signedIn });
    await waitFor(() => expect(held()).toEqual([]));
    clearTestClients();
  }
});

it("keeps what the phone holds while it has no word of the event", async () => {
  const mine: Reminder = { eventId: ID, at: AT, title: TITLE, body: "as written before" };
  const { native, held } = phone([mine]);
  const down = json(500, { error: { code: "internal", message: "x" } });
  await start(native, { routes: { [DETAIL]: down, "GET /saves": down } });
  await settle();
  expect(held()).toEqual([mine]);
});

it.each([
  ["called off", json(200, event({ status: "called_off" }))],
  ["gone", json(404, { error: "not_found" })],
])("cancels and forgets when the event is %s", async (_why, reply) => {
  const { native, held } = phone([{ eventId: ID, at: AT, title: TITLE, body: "" }]);
  const app = await start(native, { routes: { [DETAIL]: reply, "GET /saves": json(200, { saves: [] }) } });
  await waitFor(() => expect(leaveTimesText(app.prefs)).toBeUndefined());
  await waitFor(() => expect(held()).toEqual([]));
});

it.each([
  ["Saved answers with the other event", 200],
  ["Saved cannot be read again", 500],
])("carries the time over to the event this one was merged into: %s", async (_why, status) => {
  const into = event({ id: "merged-into" });
  const { native, held } = phone([{ eventId: ID, at: AT, title: TITLE, body: "" }]);
  const app = await start(native, {
    routes: {
      [DETAIL]: json(200, into),
      "GET /api/events/merged-into": json(200, into),
      // What the phone read last still has the old id.
      "GET /saves": [
        json(200, { saves: [saved()] }),
        json(status, status === 200 ? { saves: [saved(into)] } : { error: { code: "internal", message: "x" } }),
      ],
      "GET /events/merged-into/going-alone": json(200, { goingAlone: null }),
      "GET /events/merged-into/booking": json(200, { state: "none" }),
      "GET /events/merged-into/rsvp": json(200, { rsvp: null }),
    },
  });
  await waitFor(() => expect(held()).toMatchObject([{ eventId: "merged-into", at: AT, title: TITLE }]));
  await settle();
  expect(held()).toHaveLength(1);
  expect(readLeaveTimes(leaveTimesText(app.prefs))).toEqual({ "merged-into": { start: START, at: AT } });
});

it("cancels when the start moved, and keeps the old time so the page can say so", async () => {
  const { native, held } = phone();
  const app = await start(native);
  await waitFor(() => expect(held()).toHaveLength(1));
  const moved = event(starts(START + HOUR));
  // What a change notice does: it marks what the phone holds as old.
  app.transport.set(DETAIL, json(200, moved));
  app.transport.set("GET /saves", json(200, { saves: [saved(moved)] }));
  await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.eventDetails() }));
  await waitFor(() => expect(held()).toEqual([]));
  expect(leaveTimesText(app.prefs)).toBeDefined();
  // A new time for the new start is a new reminder.
  await act(async () => setLeaveTime(app.prefs, ID, { start: START + HOUR, at: AT + HOUR }));
  await waitFor(() => expect(held()[0]?.body).toContain("You said 8:15 PM, for the 9:00 PM start"));
});

const MINUTE = 60_000;
/** What the server says from now on, and which of its answers the phone asks for first. */
async function hears(app: TestApp, next: ReturnType<typeof event>, first: "page" | "saved" | "both") {
  app.transport.set(DETAIL, json(200, next));
  app.transport.set("GET /saves", json(200, { saves: [saved(next)] }));
  const queryKey = first === "saved" ? queryKeys.saves() : queryKeys.eventDetails();
  await act(() => app.queryClient.invalidateQueries({ queryKey }));
  if (first === "both") await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.saves() }));
  await settle();
}

it.each(["page", "saved", "both"] as const)("keeps the time over a small move and says the new start, heard from: %s", async (first) => {
  const { native, held } = phone();
  const app = await start(native);
  await waitFor(() => expect(held()).toHaveLength(1));
  await hears(app, event(starts(START + 10 * MINUTE)), first);
  expect(held()).toMatchObject([{ eventId: ID, at: AT }]);
  expect(held()[0]?.body).toContain("You said 7:15 PM, for the 8:10 PM start");
  // Ten minutes more are twenty from the start they agreed to, which the server tells them too.
  await hears(app, event(starts(START + 20 * MINUTE)), first);
  expect(held()).toEqual([]);
  expect(readLeaveTimes(leaveTimesText(app.prefs))).toEqual({ [ID]: { start: START, at: AT } });
});

it.each(["page", "saved"] as const)(
  "keeps the reminder as it is when the clock time goes and the day stays, heard from: %s",
  async (first) => {
    const { native, held } = phone();
    const app = await start(native);
    await waitFor(() => expect(held()).toHaveLength(1));
    const before = held();
    const day = local(START).slice(0, 10);
    const lost = event({ is_all_day: true, starts_at: null, starts_at_local: day });
    // Saved has such a day as its midnight.
    const midnight = new Date(`${day}T00:00:00+05:30`).toISOString();
    app.transport.set(DETAIL, json(200, lost));
    app.transport.set("GET /saves", json(200, { saves: [{ ...saved(), startsAt: midnight, isAllDay: true }] }));
    await act(() => app.queryClient.invalidateQueries({ queryKey: first === "page" ? queryKeys.eventDetails() : queryKeys.saves() }));
    await settle();
    expect(held()).toEqual(before);
    expect(native.cancel).not.toHaveBeenCalled();
  },
);

it("reads the event's page again when Saved says first that the start moved, once", async () => {
  const { native, held } = phone();
  const app = await start(native);
  await waitFor(() => expect(held()).toHaveLength(1));
  const before = app.transport.callsTo(DETAIL).length;
  await hears(app, event(starts(START + HOUR)), "saved");
  expect(app.transport.callsTo(DETAIL)).toHaveLength(before + 1);
  expect(app.queryClient.getQueryData(queryKeys.eventDetail(ID))).toMatchObject(starts(START + HOUR));
  expect(held()).toEqual([]);
});

it("keeps the reminder when the event gains an end days later and its start stays", async () => {
  const { native, held } = phone();
  const app = await start(native);
  await waitFor(() => expect(held()).toHaveLength(1));
  app.transport.set(DETAIL, json(200, event({ ends_at: new Date(START + 48 * HOUR).toISOString() })));
  await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.eventDetails() }));
  await settle();
  expect(native.cancel).not.toHaveBeenCalled();
  expect(held()).toHaveLength(1);
});

it("hears a move from Home's list and writes a new venue into the reminder", async () => {
  const { native, held } = phone();
  const app = await start(native);
  await waitFor(() => expect(held()).toHaveLength(1));
  const list: EventListResponse["events"] = [event({ venue: { name: "Lamp Hall", area: "kondapur", lat: null, lng: null } })];
  await act(async () => void app.queryClient.setQueryData(queryKeys.eventsHome(), list, { updatedAt: Date.now() + 1000 }));
  await waitFor(() => expect(held()[0]?.body).toContain("at Lamp Hall."));
});

it("cancels when the last plan is taken back, and not while another one stands", async () => {
  const { native, held } = phone();
  const app = await start(native, { routes: { [`GET /events/${ID}/booking`]: json(200, { state: "booked" }) } });
  await waitFor(() => expect(held()).toHaveLength(1));
  app.transport.set("GET /saves", json(200, { saves: [] }));
  await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.saves() }));
  await settle();
  expect(held()).toHaveLength(1);
  await act(async () => void app.queryClient.setQueryData(queryKeys.booking(ID), { state: "none" }));
  await waitFor(() => expect(held()).toEqual([]));
  expect(leaveTimesText(app.prefs)).toBeUndefined();
});

it("schedules nothing without permission, and does once it is given", async () => {
  const { native, access, held } = phone([], false);
  await start(native);
  await waitFor(() => expect(native.permission).toHaveBeenCalled());
  expect(held()).toEqual([]);
  access.allowed = true;
  await act(async () => permissionChanged());
  await waitFor(() => expect(held()).toHaveLength(1));
});

it("clears a past time when the person comes back", async () => {
  const listeners: ((state: AppStateStatus) => void)[] = [];
  // Jest's restore would leave the shared fake with no answer.
  const before = jest.mocked(AppState.addEventListener).getMockImplementation();
  const add = jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    listeners.push(listener as (state: AppStateStatus) => void);
    return { remove: () => undefined };
  });
  const { native } = phone();
  const app = await start(native);
  await waitFor(() => expect(native.schedule).toHaveBeenCalled());
  const now = jest.spyOn(Date, "now").mockReturnValue(START + 1);
  await act(async () => {
    for (const listener of listeners) listener("active");
  });
  await waitFor(() => expect(leaveTimesText(app.prefs)).toBeUndefined());
  now.mockRestore();
  if (before) add.mockImplementation(before);
});

it("goes with the person at sign-out", async () => {
  const { native } = phone();
  const app = await start(native);
  await waitFor(() => expect(native.schedule).toHaveBeenCalled());
  await act(async () => app.deps.wipe.run());
  expect(leaveTimesText(app.prefs)).toBeUndefined();
});
