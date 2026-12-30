import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AccessibilityInfo, Animated } from "react-native";
import * as Reanimated from "react-native-reanimated";
import { queryKeys } from "@/api/keys";
import { updateCachedReviews } from "@/api/reviews";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { passport } from "@/copy/passport";
import { review as copy } from "@/copy/review";
import { eventReviewsFixture, myReviewFixture } from "@/model/reviewFixtures";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { moments } from "@/ui/moments";
import { ReviewAction, ReviewActionView } from "./ReviewAction";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));

jest.mock("@/ui/moments", () => ({ moments: { stamped: jest.fn(), error: jest.fn() } }));

const EVENT = { id: "ev-1", category: "music" as const, starts_at_local: "2026-10-17T19:00:00+05:30", venue: { area: "madhapur" } };
const HIDDEN = { includeHiddenElements: true };

afterEach(() => {
  clearTestClients();
  jest.mocked(moments.stamped).mockClear();
  mockPush.mockClear();
});

async function open(routes: Record<string, RouteReply | RouteReply[]>) {
  const app = await createTestApp({ me: meFixture(), welcomeSeen: true, routes });
  await render(
    <AppProviders deps={app.deps}>
      <ReviewAction event={EVENT} />
    </AppProviders>,
  );
  return app;
}

it("says they went, then offers a review once the server says the window is open", async () => {
  const app = await open({
    "GET /events/ev-1/reviews": json(200, eventReviewsFixture({ attended: false, reviewWindow: "open" })),
    "PUT /events/ev-1/attendance": { status: 204, text: "", retryAfter: null },
  });
  await fireEvent.press(await screen.findByLabelText(copy.action.iWent));
  expect(await screen.findByLabelText(copy.action.write)).toBeOnTheScreen();
  expect(app.transport.callsTo("PUT /events/ev-1/attendance")[0]?.body).toBe("{}");
  await fireEvent.press(screen.getByLabelText(copy.action.write));
  expect(mockPush).toHaveBeenCalledWith("/event/ev-1/review");
});

it("offers an edit for their own review", async () => {
  await open({
    "GET /events/ev-1/reviews": json(200, eventReviewsFixture({ attended: true, reviewWindow: "open", mine: myReviewFixture() })),
  });
  expect(await screen.findByLabelText(copy.action.edit)).toBeOnTheScreen();
});

it("asks them to wait while the event is on", async () => {
  await open({ "GET /events/ev-1/reviews": json(200, eventReviewsFixture({ attended: true, reviewWindow: "not_ended" })) });
  expect(await screen.findByText(copy.action.waitForEnd)).toBeOnTheScreen();
});

it("shows nothing after the window closes", async () => {
  const app = await open({ "GET /events/ev-1/reviews": json(200, eventReviewsFixture({ attended: true, reviewWindow: "closed" })) });
  await waitFor(() => expect(app.queryClient.getQueryState(queryKeys.reviews("ev-1"))?.status).toBe("success"));
  expect(screen.queryByTestId("review-action")).toBeNull();
  expect(screen.queryByText(copy.action.waitForEnd)).toBeNull();
});

it("says so when I went does not save", async () => {
  await open({
    "GET /events/ev-1/reviews": json(200, eventReviewsFixture({ attended: false, reviewWindow: "not_ended" })),
    "PUT /events/ev-1/attendance": json(500, { error: { code: "internal", message: "x" } }),
  });
  await fireEvent.press(await screen.findByLabelText(copy.action.iWent));
  expect(await screen.findByText(copy.action.iWentFailed)).toBeOnTheScreen();
  expect(screen.queryByTestId("review-stamp", HIDDEN)).toBeNull();
  expect(moments.stamped).not.toHaveBeenCalled();
});

it("fades from I went to Write a review, and fades in when it comes late", async () => {
  const timing = jest.spyOn(Animated, "timing");
  const view = (action: Parameters<typeof ReviewActionView>[0]["action"]) => (
    <ReviewActionView action={action} onIWent={() => undefined} onWrite={() => undefined} />
  );
  await render(view("none"));
  await screen.rerender(view("iWent"));
  expect(timing).toHaveBeenCalledTimes(1);
  await screen.rerender(view("write"));
  expect(screen.getByLabelText(copy.action.write)).toBeOnTheScreen();
  expect(timing).toHaveBeenCalledTimes(2);
  timing.mockRestore();
});

describe("the stamp", () => {
  const routes = (answer: RouteReply) => ({
    "GET /events/ev-1/reviews": json(200, eventReviewsFixture({ attended: false, reviewWindow: "open" })),
    "PUT /events/ev-1/attendance": answer,
  });
  afterEach(() => jest.restoreAllMocks());

  it("comes down once the server has said yes, knocks once, and leads to the passport", async () => {
    const said = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await open(
      routes(async () => {
        await held;
        return { status: 204, text: "", retryAfter: null };
      }),
    );
    await fireEvent.press(await screen.findByLabelText(copy.action.iWent));
    expect(screen.queryByTestId("review-stamp", HIDDEN)).toBeNull();
    answer();
    expect(await screen.findByTestId("review-stamp", HIDDEN)).toHaveTextContent("MADHAPUR17 Oct");
    expect(moments.stamped).toHaveBeenCalledTimes(1);
    expect(said).toHaveBeenCalledWith(passport.fresh.stamped);
    expect(screen.getByText(passport.fresh.line)).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("review-passport"));
    expect(mockPush).toHaveBeenCalledWith("/passport");
  });

  it("brings its words up as it hits, and at once with Reduce Motion", async () => {
    const timing = jest.spyOn(Animated, "timing");
    const words = () => timing.mock.calls.map(([, config]) => config.delay).filter((delay) => delay !== undefined);
    const view = (action: "iWent" | "write") => (
      <ReviewActionView action={action} onIWent={() => undefined} passport={{ event: EVENT, onOpen: () => undefined }} />
    );
    const { unmount } = await render(view("iWent"));
    await screen.rerender(view("write"));
    expect(words()).toContain(440);
    await unmount();
    timing.mockClear();
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    await render(view("iWent"));
    await screen.rerender(view("write"));
    expect(screen.getByTestId("review-stamp-words")).toBeOnTheScreen();
    expect(words()).not.toContain(440);
  });

  it("does not fall when the yes came from somewhere else, such as the review form on top of this page", async () => {
    const app = await open(routes({ status: 204, text: "", retryAfter: null }));
    await screen.findByLabelText(copy.action.iWent);
    await act(() => updateCachedReviews(app.queryClient, "ev-1", (reviews) => ({ ...reviews, attended: true })));
    expect(await screen.findByLabelText(copy.action.write)).toBeOnTheScreen();
    expect(screen.queryByTestId("review-stamp", HIDDEN)).toBeNull();
    expect(moments.stamped).not.toHaveBeenCalled();
  });

  it("is simply there with Reduce Motion, with no knock", async () => {
    jest.spyOn(Reanimated, "useReducedMotion").mockReturnValue(true);
    await open(routes({ status: 204, text: "", retryAfter: null }));
    await fireEvent.press(await screen.findByLabelText(copy.action.iWent));
    expect(await screen.findByTestId("review-stamp", HIDDEN)).toBeOnTheScreen();
    expect(moments.stamped).not.toHaveBeenCalled();
    expect(screen.queryByTestId("burst", HIDDEN)).toBeNull();
  });

  it("is not there for an evening said before", async () => {
    await open({ "GET /events/ev-1/reviews": json(200, eventReviewsFixture({ attended: true, reviewWindow: "open" })) });
    await screen.findByLabelText(copy.action.write);
    expect(screen.queryByTestId("review-stamp", HIDDEN)).toBeNull();
  });
});
