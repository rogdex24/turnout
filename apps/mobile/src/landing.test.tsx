import { router } from "expo-router";
import { act, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { nativePush } from "@/api/pushNative";
import { json } from "@/api/testing";
import { isLanding, LANDING_MS, startLanding } from "@/providers/landing";
import { createTestApp, meFixture, type TestApp } from "@/providers/testing";
import { SAMPLE_CONFIG } from "@/screens/notice/fixtures";

// The pages as they are drawn, and the splash as it goes, in order.
const mockSeen: string[] = [];
jest.mock("@/providers/splash", () => ({ holdSplash: () => undefined, releaseSplash: () => void mockSeen.push("splash gone") }));
const mockPage = (name: string) => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  return function Page() {
    React.useEffect(() => void mockSeen.push(name), []);
    return React.createElement(View, { testID: name });
  };
};
jest.mock("@/screens/home/HomeScreen", () => ({ HomeScreen: mockPage("home") }));
jest.mock("@/screens/event/EventScreen", () => ({ EventScreen: mockPage("event") }));
let mockApp: TestApp;
jest.mock("@/providers/boot", () => ({ bootApp: () => Promise.resolve(mockApp.deps) }));
// The first launch loads every route module cold.
jest.setTimeout(20_000);

beforeEach(() => {
  mockSeen.length = 0;
});

// The second runs out, so no test starts inside the landing of the one before.
afterEach(() => act(() => jest.advanceTimersByTime(LANDING_MS)));

async function launch({ tapped, url = "/" }: { tapped?: unknown; url?: string }) {
  // As on a phone, the tap that started the app is handed over before `onTap` returns.
  jest.spyOn(nativePush, "onTap").mockImplementation((handler) => {
    if (tapped !== undefined) handler(tapped);
    return () => undefined;
  });
  mockApp = await createTestApp({ me: meFixture(), routes: { "GET /config": json(200, SAMPLE_CONFIG) } });
  await renderRouter("./src/app", { initialUrl: url });
  await waitFor(() => expect(mockSeen).toContain("splash gone"));
}

/** How each page of the app's own stack arrives and leaves: Home, then what is over it. */
function slides(): unknown[] {
  const stacks: unknown[][] = [];
  const walk = (node: unknown) => {
    if (node === null || typeof node !== "object") return;
    if (Array.isArray(node)) return void node.forEach(walk);
    const { type, children } = node as { type?: string; children?: { props: { stackAnimation?: unknown } }[] | null };
    if (type === "RNSScreenStack") stacks.push((children ?? []).map((child) => child.props.stackAnimation));
    walk(children);
  };
  walk(screen.toJSON());
  return stacks.at(-1) ?? [];
}

const push = (kind: string) => ({ kind, noticeId: "n1", planId: null, eventId: "monsoon-theory" });

test("an event link opens on the event, with Home never drawn", async () => {
  await launch({ url: "/event/monsoon-theory" });
  expect(mockSeen).toEqual(["event", "splash gone"]);
});

test("a notification that opens the app has its page over Home before the splash goes, and back returns to Home", async () => {
  await launch({ tapped: push("event_reminder") });
  expect(mockSeen).toEqual(["home", "event", "splash gone"]);
  expect(slides()).toEqual(["none", "none"]);
  await act(() => jest.advanceTimersByTime(LANDING_MS));
  // From here on Home moves as the system does, and an event as it does where the phone has no zoom.
  expect(slides()).toEqual([undefined, "fade_from_bottom"]);
  await act(() => router.back());
  await waitFor(() => expect(screen).toHavePathname("/"));
  expect(screen.getByTestId("home")).toBeOnTheScreen();
});

test("a push that opens Home does not hold the splash", async () => {
  await launch({ tapped: push("ticket_approved") });
  expect(mockSeen).toEqual(["home", "splash gone"]);
});

test("the splash goes after a second even when the page never comes", async () => {
  jest.useFakeTimers();
  startLanding();
  jest.advanceTimersByTime(LANDING_MS - 1);
  expect(mockSeen).toEqual([]);
  expect(isLanding()).toBe(true);
  jest.advanceTimersByTime(1);
  expect(mockSeen).toEqual(["splash gone"]);
  expect(isLanding()).toBe(false);
});
