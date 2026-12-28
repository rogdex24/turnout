import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Share } from "react-native";
import { safeProps } from "@/analytics/events";
import { editionFixture } from "@/api/editionFixtures";
import { FIXTURE_NOW } from "@/api/eventFixtures";
import { queryKeys } from "@/api/keys";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { picks as copy } from "@/copy/picks";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { PicksScreen } from "./PicksScreen";

const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, track: mockTrack, setArea: () => undefined }) }));

const SLUG = "weekend-2026-10-30";
const ROUTE = `GET /api/editions/${SLUG}`;

let now = FIXTURE_NOW;
beforeEach(() => {
  now = FIXTURE_NOW;
  jest.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  clearTestClients();
  mockTrack.mockClear();
  jest.restoreAllMocks();
});

async function open(reply: RouteReply | RouteReply[], fromHome = false) {
  const app = await createTestApp({ me: meFixture(), welcomeSeen: true, routes: { [ROUTE]: reply } });
  if (fromHome) app.queryClient.setQueryData(queryKeys.editionsCurrent(), [editionFixture()], { updatedAt: 1 });
  const onOpenEvent = jest.fn();
  const onSeeEvents = jest.fn();
  await render(
    <AppProviders deps={app.deps}>
      <PicksScreen slug={SLUG} onBack={jest.fn()} onOpenEvent={onOpenEvent} onSeeEvents={onSeeEvents} />
    </AppProviders>,
  );
  return { ...app, onOpenEvent, onSeeEvents };
}

it("shows each pick with its number and line, says where it ends, and opens an event", async () => {
  const app = await open(json(200, editionFixture()));
  expect(await screen.findByRole("header", { name: "Five for the weekend" })).toBeOnTheScreen();
  expect(screen.getByText("Fri 30 Oct to Sun 1 Nov. Picked by hand")).toBeOnTheScreen();
  for (const { line } of editionFixture().items) expect(screen.getByText(line)).toBeOnTheScreen();
  expect(screen.getByLabelText(copy.number(5, 5))).toBeOnTheScreen();
  expect(screen.getByText(copy.end)).toBeOnTheScreen();
  expect(screen.queryByText(/no longer listed/)).toBeNull();
  await fireEvent.press(screen.getByTestId("event-card-open-mic"));
  expect(app.onOpenEvent).toHaveBeenCalledWith("open-mic");
  expect(mockTrack.mock.calls).toEqual([["edition_opened", { slug: SLUG, kind: "weekly" }]]);
  expect(safeProps("edition_opened", { slug: SLUG, kind: "weekly" })).toEqual({ slug: SLUG, kind: "weekly" });
});

it("leaves out what has started, counts again and says how many are gone", async () => {
  now = Date.parse("2026-10-31T20:00:00+05:30");
  await open(json(200, editionFixture()));
  expect(await screen.findByRole("header", { name: "Three for the weekend" })).toBeOnTheScreen();
  expect(screen.getByText(copy.gone(2, 5))).toBeOnTheScreen();
});

it("shares the public link", async () => {
  const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
  await open(json(200, editionFixture()));
  await fireEvent.press(await screen.findByTestId("picks-share"));
  expect(share).toHaveBeenCalledWith({ message: copy.shareMessage("Five for the weekend", editionFixture().url) });
});

it("says so when it is over and offers what is on", async () => {
  now = Date.parse("2026-11-02T09:00:00+05:30");
  const app = await open(json(200, editionFixture({ items: [] })));
  expect(await screen.findByText(copy.over.title)).toBeOnTheScreen();
  expect(screen.queryByTestId("picks-share")).toBeNull();
  await fireEvent.press(screen.getByText(copy.over.action));
  expect(app.onSeeEvents).toHaveBeenCalled();
});

it("says so when there is no such edition, also when Home had saved it", async () => {
  await open(json(404, { error: "not_found" }), true);
  expect(await screen.findByText(copy.notFound.title)).toBeOnTheScreen();
});

it("shows the error with a way to try again", async () => {
  let broken = true;
  await open(() => json(broken ? 500 : 200, broken ? { error: "internal" } : editionFixture()));
  const retry = await screen.findByText(common.retry, {}, { timeout: 8000 });
  broken = false;
  await fireEvent.press(retry);
  await waitFor(() => expect(screen.getByText(copy.end)).toBeOnTheScreen(), { timeout: 8000 });
}, 20_000);

it("opens offline from what Home has read", async () => {
  const app = await open(json(500, { error: "internal" }), true);
  await act(async () => app.deps.connectivity.report(false));
  expect(screen.getByRole("header", { name: "Five for the weekend" })).toBeOnTheScreen();
  expect(await screen.findByText(common.offlineBar, {}, { timeout: 3000 })).toBeOnTheScreen();
});
