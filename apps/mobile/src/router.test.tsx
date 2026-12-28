import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Keyboard } from "react-native";
import type { RawResponse } from "@/api/client";
import { COMING_EVENTS, eventDetailFixture, eventPage } from "@/api/eventFixtures";
import { queryKeys } from "@/api/keys";
import { holdIfGated } from "@/api/pendingLink";
import type { KeyValueStore } from "@/api/prefs";
import { SECRET_KEYS } from "@/api/secureStorage";
import { json } from "@/api/testing";
import { common } from "@/copy/common";
import { you } from "@/copy/you";
import { releaseSplash } from "@/providers/splash";
import { createTestApp, meFixture, type TestApp, type TestAppOptions } from "@/providers/testing";
import { SAMPLE_CONFIG } from "@/screens/notice/fixtures";

// Skip the native splash and the real stores: MMKV does not load in Jest, so boot hands back in-memory parts.
jest.mock("@/providers/splash", () => ({ holdSplash: jest.fn(), releaseSplash: jest.fn() }));
// The first launch loads every route module cold, which takes most of the default 5 seconds on a busy machine.
jest.setTimeout(20_000);
// The app makes one sender for its one store. Here each test has a store of its own, so each gets its own sender, with no key in it.
jest.mock("@/analytics", () => {
  const { createTelemetry } = jest.requireActual<typeof import("@/analytics/telemetry")>("@/analytics/telemetry");
  return {
    telemetry: (prefs: KeyValueStore) => createTelemetry({ config: {}, prefs } as Parameters<typeof createTelemetry>[0]),
    reportError: () => undefined,
  };
});
let mockApp: TestApp;
jest.mock("@/providers/boot", () => ({ bootApp: () => Promise.resolve(mockApp.deps) }));
// Each render of the start error is counted, so a test can show it never flashed, not only that it is gone at the end.
let mockStartFailedRenders = 0;
jest.mock("@/screens/boot/StartFailed", () => {
  const actual = jest.requireActual<typeof import("@/screens/boot/StartFailed")>("@/screens/boot/StartFailed");
  return {
    StartFailed: (props: Parameters<typeof actual.StartFailed>[0]) => {
      mockStartFailedRenders += 1;
      return actual.StartFailed(props);
    },
  };
});

async function launch(options: TestAppOptions, initialUrl = "/") {
  // Home and push set-up read the config; an unscripted route reads as a dead network.
  const routes = { "GET /config": json(200, SAMPLE_CONFIG), ...options.routes };
  mockApp = await createTestApp({ ...options, routes });
  await renderRouter("./src/app", { initialUrl });
}

const on = (testID: string) => waitFor(() => expect(screen.getByTestId(testID)).toBeOnTheScreen());
const SCREENS = ["welcome", "notice", "usage", "sign-in", "profile", "location", "home", "event", "you", "start-failed"];
/** Only this screen is on show: no other step's screen sits under it or flashed before it. */
const onlyOpen = (open?: string) => {
  for (const id of SCREENS) if (id !== open) expect(screen.queryByTestId(id)).not.toBeOnTheScreen();
};

describe("signed out", () => {
  // The first render loads every route's screen, so it is the one test that pays for a cold transform of the app.
  test("a new phone starts at welcome", async () => {
    await launch({});
    await on("welcome");
    expect(screen).toHavePathname("/welcome");
  }, 30_000);

  test("Skip on welcome is remembered and opens the notice", async () => {
    await launch({});
    await on("welcome");
    // Skip comes with the invite, once the mark has gathered.
    await fireEvent.press(await screen.findByTestId("welcome-skip", undefined, { timeout: 5_000 }));
    await on("notice");
    expect(mockApp.deps.localFlags.getSnapshot().welcomeSeen).toBe(true);
  });

  test("after welcome comes the notice, before any phone screen", async () => {
    await launch({ welcomeSeen: true });
    await on("notice");
    expect(screen).toHavePathname("/notice");
  });

  test("after the notice comes the usage question, then the phone screen", async () => {
    await launch({ welcomeSeen: true, acceptedNotice: NOTICE_VERSION, unanswered: true });
    await on("usage");
    expect(screen).toHavePathname("/usage");
    await fireEvent.press(screen.getByTestId("usage-no"));
    await on("sign-in");
    onlyOpen("sign-in");
  });

  test("a usage answer given on this phone before is not asked for again", async () => {
    await launch({ welcomeSeen: true, acceptedNotice: NOTICE_VERSION });
    await on("sign-in");
  });

  test("the code screen opens over the phone screen and system back returns to it", async () => {
    await launch({
      welcomeSeen: true,
      acceptedNotice: NOTICE_VERSION,
      routes: {
        "POST /auth/otp": json(200, { challengeId: "c-1", expiresAt: "2026-10-28T10:10:00.000Z" }),
        "GET /auth/otp/c-1": json(200, { deliveryStatus: "sent" }),
      },
    });
    await on("sign-in");
    await fireEvent.changeText(screen.getByTestId("phone-input"), ["98", "765", "43210"].join(""));
    await fireEvent.press(screen.getByTestId("send-code"));
    await on("code");
    expect(screen).toHavePathname("/code");
    await act(() => router.back());
    await on("sign-in");
    expect(screen).toHavePathname("/sign-in");
  });

  test("a code asked for before the app was closed reopens the code screen, and Change number forgets it", async () => {
    const routes = { "GET /config": json(200, SAMPLE_CONFIG), "GET /auth/otp/c-1": json(200, { deliveryStatus: "sent" }) };
    mockApp = await createTestApp({ welcomeSeen: true, acceptedNotice: NOTICE_VERSION, routes });
    const sentAt = Date.now();
    const challenge = {
      phone: `+91${["98", "765", "43210"].join("")}`,
      challengeId: "c-1",
      sentAt,
      resendOpensAt: sentAt,
      expiresAt: sentAt + 600_000,
    };
    await mockApp.secure.set(SECRET_KEYS.otpChallenge, JSON.stringify(challenge));
    await renderRouter("./src/app", { initialUrl: "/" });
    await on("code");
    await fireEvent.press(screen.getByTestId("change-number"));
    await on("sign-in");
    await waitFor(() => expect(mockApp.secure.dump()[SECRET_KEYS.otpChallenge]).toBeUndefined());
  });

  test("a cold start on the code screen goes to the phone screen", async () => {
    await launch({ welcomeSeen: true, acceptedNotice: NOTICE_VERSION }, "/code");
    await on("sign-in");
  });

  test("a notice version this phone has not stored asks again", async () => {
    await launch({ welcomeSeen: true, acceptedNotice: "2000-01-01" });
    await on("notice");
  });

  test("a link into the app lands on the first open screen", async () => {
    await launch({}, "/plans");
    await on("welcome");
    onlyOpen("welcome");
  });
});

describe("signed in", () => {
  test("a current consent is missing: the notice", async () => {
    await launch({ me: meFixture({ consent: false }) });
    await on("notice");
  });

  test("a profile that is not complete: the profile screen", async () => {
    await launch({ me: meFixture({ profile: { firstName: null } }) });
    await on("profile");
  });

  test("a member who has not answered sees both questions, and any answer moves on", async () => {
    await launch({ me: meFixture(), unanswered: true, routes: { "DELETE /me/location": { status: 204, text: "", retryAfter: null } } });
    await on("usage");
    await fireEvent.press(screen.getByTestId("usage-yes"));
    await on("location");
    expect(screen).toHavePathname("/location");
    await fireEvent.press(screen.getByTestId("location-yes"));
    await on("home");
    // The phone said no, and this phone does not know what the server holds, so the server is told to forget.
    await waitFor(() => expect(mockApp.transport.callsTo("DELETE /me/location")).toHaveLength(1));
    expect(screen.queryByTestId("welcome-in", { includeHiddenElements: true })).toBeNull();
  });

  test("after the profile comes the location question, not the usage one that was answered before sign-in", async () => {
    const forget = { "DELETE /me/location": { status: 204, text: "", retryAfter: null } };
    await launch({ me: meFixture({ profile: { firstName: null } }), unanswered: true, routes: forget });
    await on("usage");
    const closed = jest.spyOn(Keyboard, "dismiss");
    await fireEvent.press(screen.getByTestId("usage-no"));
    await on("profile");
    expect(closed).not.toHaveBeenCalled();
    await act(() => mockApp.queryClient.setQueryData(queryKeys.me(), meFixture()));
    await on("location");
    // A number pad left open would cover Continue.
    expect(closed).toHaveBeenCalled();
    closed.mockRestore();
    await fireEvent.press(screen.getByTestId("location-yes"));
    await on("home");
    // The question on the way does not cost a new member their arrival.
    expect(screen.getByTestId("welcome-in", { includeHiddenElements: true })).toBeTruthy();
  });

  test("a ready account lands on Home at the root", async () => {
    await launch({ me: meFixture() });
    await on("home");
    expect(screen).toHavePathname("/");
  });

  test("a Home card opens the event and system back returns to Home", async () => {
    await launch({
      me: meFixture(),
      routes: {
        "GET /api/events": json(200, eventPage(COMING_EVENTS)),
        "GET /api/events/monsoon-theory": json(200, eventDetailFixture()),
      },
    });
    await on("home");
    await fireEvent.press(await screen.findByTestId("event-card-monsoon-theory"));
    await on("event");
    expect(screen).toHavePathname("/event/monsoon-theory");
    expect(await screen.findByTestId("event-ticket")).toBeOnTheScreen();
    await act(() => router.back());
    await on("home");
    expect(screen).toHavePathname("/");
    expect(screen.queryByTestId("event")).not.toBeOnTheScreen();
  });

  test("an event link that is opened cold shows the event, and back goes Home", async () => {
    await launch(
      { me: meFixture(), routes: { "GET /api/events/monsoon-theory": json(200, eventDetailFixture()) } },
      "/event/monsoon-theory",
    );
    await on("event");
    expect(await screen.findByTestId("event-ticket")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("back"));
    await on("home");
    expect(screen).toHavePathname("/");
  });

  test("an event link opened during onboarding opens once the profile is done, over Home", async () => {
    const show = { "GET /api/events/monsoon-theory": json(200, eventDetailFixture()) };
    await launch({ me: meFixture({ profile: { firstName: null } }), routes: show });
    await on("profile");
    // The native intent holds the link while onboarding is open; renderRouter does not run +native-intent itself.
    holdIfGated("/event/monsoon-theory");
    await act(() => mockApp.queryClient.setQueryData(queryKeys.me(), meFixture()));
    await on("event");
    expect(screen.queryByTestId("welcome-in", { includeHiddenElements: true })).toBeNull();
    expect(screen).toHavePathname("/event/monsoon-theory");
    await fireEvent.press(screen.getByTestId("back"));
    await on("home");
  });

  test("Home comes through the invite after the name is saved, and it goes by itself or at a touch", async () => {
    await launch({ me: meFixture({ profile: { firstName: null } }) });
    await on("profile");
    await act(() => mockApp.queryClient.setQueryData(queryKeys.me(), meFixture()));
    await on("home");
    const hidden = { includeHiddenElements: true };
    await fireEvent(screen.getByTestId("welcome-in", hidden), "touchStart");
    await waitFor(() => expect(screen.queryByTestId("welcome-in", hidden)).toBeNull());
    expect(screen).toHavePathname("/");
  });

  test("a member who was signed in already gets no invite over Home", async () => {
    await launch({ me: meFixture() });
    await on("home");
    expect(screen.queryByTestId("welcome-in", { includeHiddenElements: true })).toBeNull();
  });

  test("the three tabs open", async () => {
    await launch({ me: meFixture() });
    await on("home");
    await act(() => router.navigate("/reels"));
    await on("reels");
    await act(() => router.navigate("/you"));
    await on("you");
  });

  // The Plans tab and the plan, group and ticket routes left with go-together; a link to one of them is not a screen any more.
  test("a go-together route is gone", async () => {
    await launch({ me: meFixture() });
    await on("home");
    await act(() => router.navigate("/plans"));
    await on("not-found");
  });

  test("an onboarding screen is not reachable once the account is ready", async () => {
    await launch({ me: meFixture() }, "/notice");
    await waitFor(() => expect(screen.queryByTestId("notice")).not.toBeOnTheScreen());
    expect(screen.queryByTestId("profile")).not.toBeOnTheScreen();
  });

  test("signing out returns to the first signed-out screen", async () => {
    await launch({ me: meFixture(), welcomeSeen: true });
    await act(() => router.navigate("/you"));
    await on("you");
    await fireEvent.press(screen.getByText(you.signOut));
    await on("notice");
    // The next person on this phone is asked again.
    await act(() => mockApp.deps.localFlags.acceptNotice(NOTICE_VERSION));
    await on("usage");
  });

  test("the You rows open the settings pages, and back returns to You", async () => {
    await launch({ me: meFixture(), welcomeSeen: true });
    await act(() => router.navigate("/you"));
    await on("you");
    for (const [row, page, path] of [
      ["you-notifications", "settings-notifications", "/settings/notifications"],
      ["you-privacy", "settings-privacy", "/settings/privacy"],
      ["you-terms", "settings-terms", "/settings/terms"],
      ["you-grievance", "settings-grievance", "/settings/grievance"],
    ] as const) {
      await fireEvent.press(screen.getByTestId(row));
      await on(page);
      expect(screen).toHavePathname(path);
      await fireEvent.press(screen.getByTestId("back"));
      await on("you");
    }
  });

  test("deleting the account returns to welcome with everything on the phone forgotten", async () => {
    // On a phone each part of the wipe takes real time, and the screens must wait it out without an error.
    const realTimeout = jest.requireActual<typeof import("timers")>("timers").setTimeout;
    const slowPart = () => new Promise<void>((resolve) => realTimeout(resolve, 30));
    await launch({
      me: meFixture(),
      welcomeSeen: true,
      acceptedNotice: NOTICE_VERSION,
      clearImages: slowPart,
      clearPickedFiles: slowPart,
      clearNotifications: slowPart,
      routes: {
        "POST /me/delete-code": json(200, { challengeId: "challenge-1", expiresAt: "2099-01-01T00:00:00.000Z" }),
        "DELETE /me": { status: 204, text: "", retryAfter: null },
      },
    });
    await act(() => router.navigate("/you"));
    await on("you");
    await fireEvent.press(screen.getByTestId("you-delete-account"));
    await on("settings-delete-account");
    await fireEvent.press(screen.getByTestId("delete-continue"));
    await fireEvent.press(screen.getByTestId("delete-send"));
    await on("delete-code");
    mockStartFailedRenders = 0;
    await fireEvent.changeText(screen.getByTestId("delete-code-field"), "123456");
    // Both clocks move while the wipe runs: its parts take real time, and the app's retries and refetches run on the fake one.
    for (let i = 0; i < 40 && !screen.queryByTestId("welcome"); i++) {
      await act(async () => {
        jest.advanceTimersByTime(50);
        await new Promise<void>((resolve) => realTimeout(resolve, 5));
      });
    }
    await on("welcome");
    expect(mockApp.deps.localFlags.getSnapshot()).toEqual({
      welcomeSeen: false,
      acceptedNotice: null,
      usageAnswer: null,
      locationAsked: false,
    });
    expect(mockStartFailedRenders).toBe(0);
  });

  test("the storybook route goes home when Storybook is not bundled", async () => {
    await launch({ me: meFixture() }, "/storybook?story=primitives-button--primary");
    await on("home");
    expect(screen).toHavePathname("/");
  });
});

describe("start", () => {
  test("nothing shows and the splash stays up until the gate has an answer", async () => {
    let answer: (value: RawResponse) => void = () => {};
    const pending = new Promise<RawResponse>((resolve) => {
      answer = resolve;
    });
    mockApp = await createTestApp({ me: meFixture(), routes: { "GET /me": () => pending } });
    (releaseSplash as jest.Mock).mockClear();
    await renderRouter("./src/app");
    onlyOpen();
    expect(releaseSplash).not.toHaveBeenCalled();
    await act(async () => {
      answer(json(200, meFixture()));
    });
    await on("home");
    expect(releaseSplash).toHaveBeenCalled();
  });

  test("a signed-in member with no connection and nothing saved sees a retry, not a wrong screen", async () => {
    await launch({ me: meFixture(), routes: { "GET /me": new Error("no network") } });
    // The query retries once after a second before it pauses for the network.
    await waitFor(() => expect(screen.getByTestId("start-failed")).toBeOnTheScreen(), { timeout: 4000 });
    onlyOpen("start-failed");
    expect(screen.getByText(common.errorOffline)).toBeOnTheScreen();
    mockApp.transport.set("GET /me", json(200, meFixture()));
    await fireEvent.press(screen.getByText(common.retry));
    await on("home");
  });
});
