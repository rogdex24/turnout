import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ApiEventDetail } from "@turnout/contract/events";
import { Linking, Platform } from "react-native";
import { savedFromEvent } from "@/api/activity";
import { eventDetailFixture } from "@/api/eventFixtures";
import { leaveTimesText, readLeaveTimes, setLeaveTime } from "@/api/leaveTimes";
import { nativePush } from "@/api/pushNative";
import { clearTestClients, json } from "@/api/testing";
import { leave as copy } from "@/copy/leave";
import { settings } from "@/copy/settings";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { LeaveTime } from "./LeaveTime";

const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, track: mockTrack }) }));

const at = (local: string) => Date.parse(`${local}:00+05:30`);
const starts = (local: string) => ({ starts_at_local: local, starts_at: new Date(local).toISOString() });
const EVENT = eventDetailFixture();
const START = at("2026-10-30T20:00");
const HIDDEN = { includeHiddenElements: true };

let now: jest.SpyInstance;
let request: jest.SpyInstance;
let permission: jest.SpyInstance;
beforeEach(() => {
  now = jest.spyOn(Date, "now").mockReturnValue(at("2026-10-29T10:00"));
  permission = jest.spyOn(nativePush, "permission").mockResolvedValue({ status: "undetermined", canAskAgain: true });
  request = jest.spyOn(nativePush, "requestPermission").mockResolvedValue({ status: "granted", canAskAgain: true });
});
afterEach(() => {
  clearTestClients();
  for (const spy of [now, permission, request]) spy.mockRestore();
  mockTrack.mockClear();
});

type Plan = "none" | "unread" | "saved" | "alone" | "booked" | "coming";

async function open(plan: Plan = "saved", { event = EVENT, stored = null as { start: number; at: number } | null } = {}) {
  const read = (body: unknown) => (plan === "unread" ? new Error("no network") : json(200, body));
  const app = await createTestApp({
    me: meFixture(),
    welcomeSeen: true,
    routes: {
      "GET /saves": read({ saves: plan === "saved" ? [savedFromEvent(event, "2026-10-28T10:00:00.000Z")] : [] }),
      [`GET /events/${event.id}/going-alone`]: read({ goingAlone: plan === "alone" ? { mine: true, tellHost: false } : null }),
      [`GET /events/${event.id}/booking`]: read({ state: plan === "booked" ? "booked" : "ask" }),
      [`GET /events/${event.id}/rsvp`]: read({ rsvp: plan === "coming" ? { shared: false, instagram: null, passed: false } : null }),
    },
  });
  if (stored) setLeaveTime(app.prefs, event.id, stored);
  const page = (shown: ApiEventDetail) => (
    <AppProviders deps={app.deps}>
      <LeaveTime event={shown} />
    </AppProviders>
  );
  const view = await render(page(event));
  return {
    ...app,
    update: (shown: ApiEventDetail) => view.rerender(page(shown)),
    leave: () => readLeaveTimes(leaveTimesText(app.prefs))[event.id],
  };
}

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));
const value = () => screen.getByLabelText(copy.control).props.accessibilityValue.text;

describe("when it asks", () => {
  it.each(["saved", "alone", "booked"] as const)("asks someone whose plan is: %s", async (plan) => {
    await open(plan);
    expect(await screen.findByText(copy.question)).toBeOnTheScreen();
    expect(value()).toBe("7:15 PM");
  });

  it("asks someone who said they are coming to an event with no booking page", async () => {
    await open("coming", { event: eventDetailFixture({ ticket_url: "https://wa.me/12025550100" }) });
    expect(await screen.findByText(copy.question)).toBeOnTheScreen();
  });

  it.each([
    ["there is no plan", "none", EVENT, "2026-10-29T10:00"],
    ["only the day is known", "saved", eventDetailFixture({ starts_at_local: "2026-10-30" }), "2026-10-29T10:00"],
    ["it is called off", "saved", eventDetailFixture({ status: "called_off" }), "2026-10-29T10:00"],
    ["the last time has gone by", "saved", EVENT, "2026-10-30T19:50"],
  ] as const)("asks nothing when %s", async (_why, plan, event, clock) => {
    now.mockReturnValue(at(clock));
    await open(plan, { event });
    await settle();
    expect(screen.queryByTestId("leave-time")).toBeNull();
  });
});

it("moves by quarter hours with the buttons and a screen reader's swipe, and stops at the ends", async () => {
  now.mockReturnValue(at("2026-10-30T19:00"));
  await open();
  await screen.findByText(copy.question);
  await fireEvent.press(screen.getByTestId("leave-later", HIDDEN));
  expect(value()).toBe("7:30 PM");
  const swipe = (actionName: string) =>
    fireEvent(screen.getByLabelText(copy.control), "accessibilityAction", { nativeEvent: { actionName } });
  await swipe("increment");
  await swipe("increment");
  expect(value()).toBe("7:45 PM");
  expect(screen.getByTestId("leave-later", HIDDEN)).toBeDisabled();
  for (const _ of [1, 2, 3]) await swipe("decrement");
  // 7:00 is now.
  expect(value()).toBe("7:15 PM");
  expect(screen.getByTestId("leave-earlier", HIDDEN)).toBeDisabled();
});

it("keeps the time on the phone, asks for notifications only then, and counts no time and no event", async () => {
  const app = await open();
  await screen.findByText(copy.question);
  expect(request).not.toHaveBeenCalled();
  const before = app.transport.calls.length;
  await fireEvent.press(screen.getByTestId("leave-remind"));
  expect(await screen.findByText("You leave at 7:15 PM")).toBeOnTheScreen();
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  expect(app.leave()).toEqual({ start: START, at: at("2026-10-30T19:15") });
  await waitFor(() => expect(screen.queryByText(copy.silent)).toBeNull());

  await fireEvent.press(screen.getByLabelText(copy.changeLabel));
  await fireEvent.press(screen.getByTestId("leave-earlier", HIDDEN));
  await fireEvent.press(screen.getByTestId("leave-remind"));
  expect(await screen.findByText("You leave at 7:00 PM")).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText(copy.removeLabel));
  expect(await screen.findByText(copy.question)).toBeOnTheScreen();
  expect(app.leave()).toBeUndefined();
  expect(mockTrack.mock.calls.filter(([name]) => name === "leave_time_set")).toEqual([
    ["leave_time_set", { set: true }],
    ["leave_time_set", { set: true }],
    ["leave_time_set", { set: false }],
  ]);
  expect(app.transport.calls.slice(before).filter(({ method }) => method !== "GET")).toEqual([]);
});

it("keeps the time after a no, says the phone won't remind them, and leads to the settings", async () => {
  const settingsPage = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
  request.mockResolvedValue({ status: "denied", canAskAgain: false });
  await open();
  await fireEvent.press(await screen.findByTestId("leave-remind"));
  expect(await screen.findByText(copy.silent)).toBeOnTheScreen();
  expect(screen.getByText("You leave at 7:15 PM")).toBeOnTheScreen();
  await fireEvent.press(screen.getByText(settings.notifications.openSettings));
  expect(settingsPage).toHaveBeenCalledTimes(1);
  settingsPage.mockRestore();
});

it("shows a time that is set while the plan cannot be read, asks nothing without one, and drops it once no plan is left", async () => {
  const stored = { start: START, at: at("2026-10-30T19:15") };
  await open("unread", { stored });
  expect(await screen.findByText("You leave at 7:15 PM")).toBeOnTheScreen();
  await screen.unmount();
  await open("unread");
  await settle();
  expect(screen.queryByTestId("leave-time")).toBeNull();
  await screen.unmount();
  await open("none", { stored });
  await settle();
  expect(screen.queryByTestId("leave-time")).toBeNull();
});

it("says on Android that the reminder can be late, once the phone will give one", async () => {
  const os = jest.replaceProperty(Platform, "OS", "android");
  permission.mockResolvedValue({ status: "granted", canAskAgain: true });
  await open("saved", { stored: { start: START, at: at("2026-10-30T19:15") } });
  expect(await screen.findByText(copy.late)).toBeOnTheScreen();
  os.restore();
});

it("says that the start changed, and asks again from the new start", async () => {
  const app = await open("saved", { stored: { start: START, at: at("2026-10-30T19:15") } });
  await screen.findByText("You leave at 7:15 PM");
  await app.update(eventDetailFixture(starts("2026-10-31T21:00:00+05:30")));
  expect(await screen.findByText(copy.moved("Fri 30 Oct, 8:00 PM", "Sat 31 Oct, 9:00 PM"))).toBeOnTheScreen();
  expect(value()).toBe("8:15 PM");
});

it("keeps the time over a small move, and when the clock time goes, where it can still be removed", async () => {
  const app = await open("saved", { stored: { start: START, at: at("2026-10-30T19:15") } });
  await screen.findByText("You leave at 7:15 PM");
  await app.update(eventDetailFixture(starts("2026-10-30T20:10:00+05:30")));
  await settle();
  expect(screen.getByText("You leave at 7:15 PM")).toBeOnTheScreen();
  await app.update(eventDetailFixture({ is_all_day: true, starts_at: null, starts_at_local: "2026-10-30" }));
  await settle();
  expect(screen.getByText("You leave at 7:15 PM")).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText(copy.removeLabel));
  await waitFor(() => expect(screen.queryByTestId("leave-time")).toBeNull());
  expect(app.leave()).toBeUndefined();
});

it("offers no change when a small move leaves no other time to choose, also while one is being chosen", async () => {
  now.mockReturnValue(at("2026-10-30T18:29"));
  const app = await open("saved", {
    event: eventDetailFixture(starts("2026-10-30T19:00:00+05:30")),
    stored: { start: at("2026-10-30T19:00"), at: at("2026-10-30T18:45") },
  });
  await fireEvent.press(await screen.findByLabelText(copy.changeLabel));
  expect(await screen.findByText(copy.question)).toBeOnTheScreen();
  now.mockReturnValue(at("2026-10-30T18:32"));
  await app.update(eventDetailFixture(starts("2026-10-30T18:50:00+05:30")));
  expect(await screen.findByText("You leave at 6:45 PM", undefined, { timeout: 6_000 })).toBeOnTheScreen();
  expect(screen.queryByLabelText(copy.changeLabel)).toBeNull();
  await fireEvent.press(screen.getByLabelText(copy.removeLabel));
  await waitFor(() => expect(app.leave()).toBeUndefined());
}, 10_000);

it("keeps a time that is set when the event turns out to go on for days, until it is removed", async () => {
  const app = await open("saved", { stored: { start: START, at: at("2026-10-30T19:15") } });
  await screen.findByText("You leave at 7:15 PM");
  await app.update(eventDetailFixture({ ends_at: "2026-11-01T14:30:00.000Z" }));
  await settle();
  expect(screen.getByText("You leave at 7:15 PM")).toBeOnTheScreen();
  await fireEvent.press(screen.getByLabelText(copy.removeLabel));
  await waitFor(() => expect(screen.queryByTestId("leave-time")).toBeNull());
  expect(app.leave()).toBeUndefined();
});

it("names the day for an event just after midnight", async () => {
  await open("saved", { event: eventDetailFixture(starts("2026-10-31T00:15:00+05:30")) });
  await screen.findByText(copy.question);
  expect(value()).toBe("11:30 PM, Fri 30 Oct");
  await fireEvent.press(screen.getByTestId("leave-remind"));
  expect(await screen.findByText("You leave on Fri 30 Oct at 11:30 PM")).toBeOnTheScreen();
});

it("offers the event to the phone's calendar, and says so when nothing opens", async () => {
  const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  await open("saved", { stored: { start: START, at: at("2026-10-30T19:15") } });
  await fireEvent.press(await screen.findByText(copy.calendar));
  expect(openURL).toHaveBeenLastCalledWith("https://go.example.com/e/monsoon-theory.ics");
  const os = jest.replaceProperty(Platform, "OS", "android");
  openURL.mockRejectedValue(new Error("no app"));
  await fireEvent.press(screen.getByText(copy.calendar));
  os.restore();
  expect(openURL).toHaveBeenLastCalledWith(expect.stringContaining("https://calendar.google.com/calendar/render?action=TEMPLATE"));
  expect(await screen.findByText(copy.calendarFailed)).toBeOnTheScreen();
  openURL.mockRestore();
});
