import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { COMING_EVENTS, eventDetailFixture, eventPage } from "@/api/eventFixtures";
import { hostFixture } from "@/api/hostFixtures";
import { PREF_KEYS } from "@/api/prefs";
import { json } from "@/api/testing";
import { you } from "@/copy/you";
import { createTestApp, meFixture, type TestApp, type TestAppOptions } from "@/providers/testing";
import { SAMPLE_CONFIG } from "@/screens/notice/fixtures";

// The whole app with only the sender replaced, so what is asserted is what the root and the screens tell it.
jest.mock("@/providers/splash", () => ({ holdSplash: jest.fn(), releaseSplash: jest.fn() }));
jest.setTimeout(30_000);
let mockApp: TestApp;
jest.mock("@/providers/boot", () => ({ bootApp: () => Promise.resolve(mockApp.deps) }));
const mockSender = {
  start: jest.fn(),
  setConsent: jest.fn(),
  signOut: jest.fn(),
  track: jest.fn(),
  identify: jest.fn(),
  setArea: jest.fn(),
  screen: jest.fn(),
  touch: jest.fn(),
  sdk: jest.fn((): object | null => null),
  subscribe: jest.fn((_listener: () => void) => () => {}),
};
jest.mock("@/analytics", () => ({ telemetry: () => mockSender, reportError: jest.fn() }));
// The SDK is loaded only once there is a client to give it.
const mockSurveys = jest.fn();
jest.mock("posthog-react-native", () => ({
  PostHogSurveyProvider: (props: object) => {
    mockSurveys(props);
    return null;
  },
}));

beforeEach(() => {
  for (const mock of Object.values(mockSender)) mock.mockClear();
  mockSender.sdk.mockReturnValue(null);
});

async function launch(options: TestAppOptions, initialUrl = "/") {
  mockApp = await createTestApp({ ...options, routes: { "GET /config": json(200, SAMPLE_CONFIG), ...options.routes } });
  await renderRouter("./src/app", { initialUrl });
}
const on = (testID: string) => waitFor(() => expect(screen.getByTestId(testID)).toBeOnTheScreen());
/** The screens named so far, a repeat of the one before left out as the sender does. */
const screens = () => mockSender.screen.mock.calls.map(([name]) => name).filter((name, i, all) => name !== all[i - 1]);

test("names each screen by its route pattern, never with the real id", async () => {
  await launch({
    me: meFixture(),
    routes: { "GET /api/events": json(200, eventPage(COMING_EVENTS)), "GET /api/events/monsoon-theory": json(200, eventDetailFixture()) },
  });
  await on("home");
  await fireEvent.press(await screen.findByTestId("event-card-monsoon-theory"));
  await on("event");
  await act(() => router.back());
  await on("home");
  await act(() => router.navigate("/you"));
  await on("you");
  expect(screens()).toEqual(["home", "event/[id]", "home", "you"]);
});

const REEL = {
  id: "reel-1",
  source: "instagram",
  shortcode: "CODE1x",
  eventId: "monsoon-theory",
  eventTitle: "Monsoon Theory",
  startsAt: "2026-12-12T13:30:00.000Z",
  saved: false,
};

/** Opens the Reels tab with one reel in it. */
async function openReels() {
  await launch({
    me: meFixture(),
    routes: { "GET /reels": json(200, { reels: [REEL], next: null }), "GET /api/events/monsoon-theory": json(200, eventDetailFixture()) },
  });
  await on("home");
  mockSender.screen.mockClear();
  await act(() => router.navigate("/reels"));
  // The loading view has the same test id and does not measure itself, so the feed comes first.
  await waitFor(() => expect(screen.getByTestId("reels").props.onLayout).toBeDefined());
  await act(async () => fireEvent(screen.getByTestId("reels"), "layout", { nativeEvent: { layout: { width: 390, height: 844 } } }));
}

test("names the show beside a reel, the reel on the way back, and the show again when its tab comes back", async () => {
  await openReels();
  await fireEvent.press(await screen.findByTestId("reel-show-line"));
  expect(screens()).toEqual(["reels", "reels/event"]);
  await fireEvent.press(await screen.findByTestId("back"));
  expect(screens()).toEqual(["reels", "reels/event", "reels"]);

  await fireEvent.press(screen.getByTestId("reel-show-line"));
  mockSender.screen.mockClear();
  await act(() => router.navigate("/you"));
  await on("you");
  expect(screens()).toEqual(["you"]);
  await act(() => router.navigate("/reels"));
  await act(() => jest.advanceTimersByTimeAsync(100));
  expect(screens()).toEqual(["you", "reels", "reels/event"]);
});

const tracked = (event: string) => mockSender.track.mock.calls.filter(([name]) => name === event).map(([, props]) => props);
/** What our own count was sent. */
const views = async () => {
  await act(() => mockApp.deps.stats.flush());
  return mockApp.transport
    .callsTo("POST /stats")
    .flatMap((call) => JSON.parse(call.body ?? "").views as { kind: string; id: string; source: string }[])
    .map((view) => `${view.kind} ${view.id} ${view.source}`);
};
const pagedTo = (x: number) => ({ nativeEvent: { contentOffset: { x, y: 0 } } });

// The show's page was mounted as the drag began, and counted itself as seen then.
test("a half-swipe that snaps back to the reel is no view of the show; the swipe that settles on it is one", async () => {
  await openReels();
  const pager = await screen.findByTestId("reel-page");
  await fireEvent(pager, "scrollBeginDrag", pagedTo(10));
  await waitFor(() => expect(screen.getByTestId("event-ticket", { includeHiddenElements: true })).toBeTruthy());
  await fireEvent(pager, "momentumScrollEnd", pagedTo(0));
  expect(tracked("event_viewed")).toEqual([]);

  await fireEvent(pager, "scrollBeginDrag", pagedTo(10));
  await fireEvent(pager, "momentumScrollEnd", pagedTo(390));
  expect(tracked("event_viewed")).toEqual([{ event_id: "monsoon-theory", host_id: "org-monsoon", from: "reel" }]);
  expect(await views()).toEqual(["reel_seen reel-1 reel", "event monsoon-theory reel"]);

  // Back to the reel and across again is a second look.
  await fireEvent(pager, "momentumScrollEnd", pagedTo(0));
  await fireEvent(pager, "momentumScrollEnd", pagedTo(390));
  expect(tracked("event_viewed")).toHaveLength(2);
});

const EVENT_ROUTES = {
  "GET /api/events": json(200, eventPage(COMING_EVENTS)),
  "GET /api/events/monsoon-theory": json(200, eventDetailFixture()),
  "GET /api/organisers/org-monsoon": json(200, hostFixture({ id: "org-monsoon" })),
  "GET /follows": json(200, {
    follows: [{ kind: "organiser", id: "org-monsoon", name: "Monsoon Collective", followedAt: "2026-10-01T10:00:00.000Z" }],
  }),
  "GET /saves": json(200, {
    saves: [
      {
        eventId: "monsoon-theory",
        title: "Monsoon",
        startsAt: "2026-10-30T20:00:00+05:30",
        isAllDay: false,
        savedAt: "2026-10-01T10:00:00.000Z",
      },
    ],
  }),
};

test("each way to an event or a host says where the person came from", async () => {
  await launch({ me: meFixture(), routes: EVENT_ROUTES });
  await on("home");
  await fireEvent.press(await screen.findByTestId("event-card-monsoon-theory"));
  await fireEvent.press(await screen.findByTestId("event-host"));
  await fireEvent.press(await screen.findByTestId("host-event-monsoon-theory"));
  await waitFor(() => expect(tracked("event_viewed")).toHaveLength(2));
  await act(() => router.navigate("/saved"));
  await fireEvent.press(await screen.findByTestId("saved-host-org-monsoon"));
  await screen.findByTestId("host-follow");
  await act(() => router.back());
  await fireEvent.press(await screen.findByTestId("saved-event-monsoon-theory"));
  await waitFor(() => expect(tracked("event_viewed")).toHaveLength(3));
  expect(await views()).toEqual([
    "event monsoon-theory home",
    "host org-monsoon event",
    "event monsoon-theory host",
    "host org-monsoon saved",
    "event monsoon-theory saved",
  ]);
  expect(tracked("event_viewed").map((props) => props.from)).toEqual(["home", "host", "saved"]);
});

test("an event found by search says so, and the search counts it as opened", async () => {
  await launch({ me: meFixture(), routes: EVENT_ROUTES });
  await on("home");
  await fireEvent.press(await screen.findByTestId("home-search"));
  await fireEvent.changeText(await screen.findByTestId("search-input"), "monsoon");
  await screen.findByTestId("search-summary");
  // Home lies under the search screen with the same card.
  await fireEvent.press(within(screen.getByTestId("search")).getByTestId("event-card-monsoon-theory"));
  await waitFor(() => expect(tracked("event_viewed").map((props) => props.from)).toEqual(["search"]));
  expect(screens()).toEqual(["home", "search", "event/[id]"]);
  expect(await views()).toEqual(["event monsoon-theory search"]);
  const sent = mockApp.transport.callsTo("POST /stats").flatMap((call) => JSON.parse(call.body ?? "").searches);
  expect(sent).toMatchObject([{ text: "monsoon", results: COMING_EVENTS.length, openedEventId: "monsoon-theory" }]);
  expect(tracked("searched")).toEqual([]);
  await act(() => router.back());
  await on("search");
  await act(() => router.back());
  await on("home");
  expect(tracked("searched")).toEqual([{ text: "monsoon", results: COMING_EVENTS.length, opened: true }]);
});

test("an event opened by a link from outside counts as a link", async () => {
  await launch({ me: meFixture(), routes: EVENT_ROUTES }, "/event/monsoon-theory");
  await waitFor(() => expect(tracked("event_viewed").map((props) => props.from)).toEqual(["link"]));
});

test("says which onboarding step was finished, and nothing for a sign-out", async () => {
  await launch({
    me: meFixture(),
    welcomeSeen: true,
    unanswered: true,
    routes: { "POST /auth/sign-out": { status: 204, text: "", retryAfter: null } },
  });
  await on("usage");
  // The sender is a stand-in, so the answer is stored here the way it stores it.
  mockSender.setConsent.mockImplementationOnce(() => mockApp.prefs.set(PREF_KEYS.usageConsent, "0"));
  await fireEvent.press(screen.getByTestId("usage-no"));
  await on("location");
  await fireEvent.press(screen.getByTestId("location-yes"));
  await on("home");
  expect(tracked("onboarding_step_done")).toEqual([{ step: "usage" }, { step: "location" }]);
  await act(() => mockApp.deps.session.signOut());
  await on("notice");
  expect(tracked("onboarding_step_done")).toHaveLength(2);
});

test("tells who is signed in by id only, and nothing before that", async () => {
  await launch({ welcomeSeen: true });
  await on("notice");
  expect(mockSender.identify).not.toHaveBeenCalled();
  expect(screens()).toEqual(["notice"]);
  await launch({ me: meFixture() });
  await on("home");
  expect(new Set(mockSender.identify.mock.calls.flat())).toEqual(new Set([mockApp.deps.prefs.getString(PREF_KEYS.userId)]));
});

test("hears a tap anywhere in the app, and not a scroll", async () => {
  await launch({ me: meFixture() });
  await act(() => router.navigate("/you"));
  await on("you");
  const row = screen.getByText(you.signOut);
  const at = (pageY: number) => ({ nativeEvent: { pageX: 40, pageY } });
  await fireEvent(row, "touchStartCapture", at(300));
  await fireEvent(row, "touchEndCapture", at(180));
  expect(mockSender.touch).not.toHaveBeenCalled();
  await fireEvent(row, "touchStartCapture", at(300));
  await fireEvent(row, "touchEndCapture", at(304));
  expect(mockSender.touch).toHaveBeenCalledTimes(1);
});

test("mounts the survey pop-ups when sharing goes on, without mounting the app again", async () => {
  await launch({ me: meFixture() });
  await on("home");
  const home = screen.getByTestId("home");
  expect(mockSurveys).not.toHaveBeenCalled();
  const client = {};
  mockSender.sdk.mockReturnValue(client);
  await act(async () => {
    for (const [listener] of mockSender.subscribe.mock.calls) listener();
  });
  expect(mockSurveys).toHaveBeenCalledWith(expect.objectContaining({ client }));
  expect(screen.getByTestId("home")).toBe(home);
});
