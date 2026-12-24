import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { review } from "@/copy/review";
import { eventReviewsFixture, myReviewFixture } from "@/model/reviewFixtures";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { ReviewFormScreen } from "./ReviewFormScreen";

const copy = review.form;
const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, setConsent: () => undefined, track: mockTrack }) }));

afterEach(() => {
  clearTestClients();
  mockTrack.mockClear();
});

const READ = "GET /events/ev-1/reviews";
const WRITE = "PUT /events/ev-1/review";

async function open(routes: Record<string, RouteReply | RouteReply[]>) {
  const app = await createTestApp({ me: meFixture(), welcomeSeen: true, routes });
  const onSeeEvents = jest.fn();
  await render(
    <AppProviders deps={app.deps}>
      <ReviewFormScreen eventId="ev-1" onBack={jest.fn()} onSeeEvents={onSeeEvents} />
    </AppProviders>,
  );
  return { ...app, onSeeEvents };
}

async function fill() {
  await fireEvent.press(screen.getByTestId("review-star-4"));
  // Three "Yes" chips, in order: newcomer-friendly, welcomed, would go again.
  for (const chip of screen.getAllByLabelText(copy.yes)) await fireEvent.press(chip);
  await fireEvent.changeText(screen.getByTestId("review-body"), "  Came alone, left with three new friends.  ");
}

it("posts a first review and thanks them", async () => {
  const app = await open({
    [READ]: json(200, eventReviewsFixture({ attended: true, reviewWindow: "open" })),
    [WRITE]: json(200, { review: myReviewFixture({ rating: 4 }) }),
  });
  await screen.findByText(copy.rating);
  await fill();
  await fireEvent.press(screen.getByLabelText(copy.save));
  expect(await screen.findByText(copy.posted)).toBeOnTheScreen();
  expect(JSON.parse(String(app.transport.callsTo(WRITE)[0]?.body))).toEqual({
    rating: 4,
    newcomerFriendly: "yes",
    wasWelcomed: true,
    wouldReturn: true,
    body: "Came alone, left with three new friends.",
  });
  expect(mockTrack).toHaveBeenCalledWith("review_posted", { event_id: "ev-1", rating: 4 });
});

it("asks for the missing answers instead of posting", async () => {
  const app = await open({ [READ]: json(200, eventReviewsFixture({ attended: true, reviewWindow: "open" })) });
  await fireEvent.press(await screen.findByLabelText(copy.save));
  expect(await screen.findByText(copy.missing)).toBeOnTheScreen();
  expect(app.transport.callsTo(WRITE)).toHaveLength(0);
});

it("starts an edit from their own review", async () => {
  await open({ [READ]: json(200, eventReviewsFixture({ attended: true, reviewWindow: "open", mine: myReviewFixture() })) });
  expect(await screen.findByLabelText(copy.saveEdit)).toBeOnTheScreen();
  expect(screen.getByTestId("review-body").props.value).toBe(myReviewFixture().body);
});

it("says reviews are closed when the server refuses with 409", async () => {
  await open({
    [READ]: json(200, eventReviewsFixture({ attended: true, reviewWindow: "open" })),
    [WRITE]: json(409, { error: { code: "outside_window", message: "closed" } }),
  });
  await screen.findByText(copy.rating);
  await fill();
  await fireEvent.press(screen.getByLabelText(copy.save));
  expect(await screen.findByText(copy.closed)).toBeOnTheScreen();
});

it("asks them to say they went first when the server refuses with 403", async () => {
  await open({
    [READ]: json(200, eventReviewsFixture({ attended: true, reviewWindow: "open" })),
    [WRITE]: json(403, { error: { code: "forbidden", message: "say you went" } }),
  });
  await screen.findByText(copy.rating);
  await fill();
  await fireEvent.press(screen.getByLabelText(copy.save));
  expect(await screen.findByText(copy.notAttended)).toBeOnTheScreen();
});

const NOT_ATTENDED = json(200, eventReviewsFixture({ attended: false, reviewWindow: "open" }));
const ATTEND = "PUT /events/ev-1/attendance";
const NO_CONTENT = { status: 204, text: "", retryAfter: null };

it("offers I went to someone a notice brought here before they said so, and then the form", async () => {
  const app = await open({ [READ]: NOT_ATTENDED, [ATTEND]: NO_CONTENT });
  await screen.findByText(review.action.didYouGo);
  expect(screen.queryByLabelText(copy.save)).toBeNull();
  await fireEvent.press(screen.getByLabelText(review.action.iWent));
  expect(await screen.findByLabelText(copy.save)).toBeOnTheScreen();
  expect(screen.queryByText(review.action.didYouGo)).toBeNull();
  expect(app.transport.callsTo(ATTEND)).toHaveLength(1);
});

it("says so when I went does not save, and keeps the form closed", async () => {
  await open({ [READ]: NOT_ATTENDED, [ATTEND]: json(500, { error: { code: "internal", message: "x" } }) });
  await fireEvent.press(await screen.findByLabelText(review.action.iWent));
  expect(await screen.findByText(review.action.iWentFailed)).toBeOnTheScreen();
  expect(screen.queryByLabelText(copy.save)).toBeNull();
});

it("offers I went when the server refuses the post for it, and keeps the answers", async () => {
  await open({
    [READ]: [json(200, eventReviewsFixture({ attended: true, reviewWindow: "open" })), NOT_ATTENDED],
    [WRITE]: json(403, { error: { code: "forbidden", message: "say you went" } }),
    [ATTEND]: NO_CONTENT,
  });
  await screen.findByText(copy.rating);
  await fill();
  await fireEvent.press(screen.getByLabelText(copy.save));
  await fireEvent.press(await screen.findByLabelText(review.action.iWent));
  expect((await screen.findByTestId("review-body")).props.value).toContain("three new friends");
  expect(screen.queryByText(copy.notAttended)).toBeNull();
});

it("does not offer the form while the event is on", async () => {
  await open({ [READ]: json(200, eventReviewsFixture({ attended: true, reviewWindow: "not_ended" })) });
  expect(await screen.findByText(copy.notEnded)).toBeOnTheScreen();
  expect(screen.queryByLabelText(copy.save)).toBeNull();
});

it("says the event is gone when it was delisted", async () => {
  const app = await open({ [READ]: json(404, { error: { code: "not_found", message: "gone" } }) });
  await fireEvent.press(await screen.findByLabelText(copy.seeEvents));
  expect(app.onSeeEvents).toHaveBeenCalled();
});

it("keeps the same text field when the note comes and goes, so the keyboard stays", async () => {
  await open({ [READ]: json(200, eventReviewsFixture({ attended: true, reviewWindow: "open" })) });
  const field = await screen.findByTestId("review-body");
  await fireEvent.press(screen.getByLabelText(copy.save));
  expect(screen.getByText(copy.missing)).toBeOnTheScreen();
  await fireEvent.changeText(field, "Kind people");
  expect(screen.queryByText(copy.missing)).toBeNull();
  expect(screen.getByTestId("review-body")).toBe(field);
});

it("keeps the error on screen, with the button busy, while Try again waits", async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let failed = false;
  await open({
    [READ]: async () => {
      if (!failed) {
        failed = true;
        return json(400, { error: { code: "validation", message: "x" } });
      }
      await gate;
      return json(200, eventReviewsFixture({ attended: true, reviewWindow: "open" }));
    },
  });
  await fireEvent.press(await screen.findByRole("button", { name: common.retry }));
  await waitFor(() => expect(screen.getByRole("button", { name: common.retry })).toBeBusy());
  expect(screen.queryByLabelText(copy.loading)).toBeNull();
  await act(async () => release());
  expect(await screen.findByText(copy.rating)).toBeOnTheScreen();
});

it("stays gone, with no Try again, while a gone event is read again", async () => {
  const app = await open({ [READ]: json(404, { error: { code: "not_found", message: "x" } }) });
  await screen.findByText(copy.gone);
  app.transport.set(READ, () => new Promise(() => {}));
  await act(async () => void app.queryClient.invalidateQueries());
  expect(screen.queryByText(common.retry)).toBeNull();
});
