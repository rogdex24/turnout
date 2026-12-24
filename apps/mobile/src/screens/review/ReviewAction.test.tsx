import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Animated } from "react-native";
import { queryKeys } from "@/api/keys";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { review as copy } from "@/copy/review";
import { eventReviewsFixture, myReviewFixture } from "@/model/reviewFixtures";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { ReviewAction, ReviewActionView } from "./ReviewAction";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));

afterEach(() => {
  clearTestClients();
  mockPush.mockClear();
});

async function open(routes: Record<string, RouteReply | RouteReply[]>) {
  const app = await createTestApp({ me: meFixture(), welcomeSeen: true, routes });
  await render(
    <AppProviders deps={app.deps}>
      <ReviewAction eventId="ev-1" />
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
