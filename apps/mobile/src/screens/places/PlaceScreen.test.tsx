import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { PLACE_HOURS_NOTE, type PlaceDetail } from "@turnout/contract/places";
import { Share } from "react-native";
import { openInApp, openMap } from "@/api/browser";
import { EVENTS, FIXTURE_NOW } from "@/api/eventFixtures";
import { queryKeys } from "@/api/keys";
import { placeDetailFixture, placeFixture } from "@/api/placeFixtures";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { places as copy } from "@/copy/places";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { PlaceScreen } from "./PlaceScreen";

jest.mock("@/api/browser", () => ({
  openInApp: jest.fn(async () => true),
  openMap: jest.fn(async () => undefined),
  closeInApp: jest.fn(),
}));

let now = FIXTURE_NOW;
beforeEach(() => {
  now = FIXTURE_NOW;
  jest.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  clearTestClients();
  jest.mocked(openInApp).mockClear();
  jest.restoreAllMocks();
});

const SLUG = "seed-lake-path";
/** The photo comes as a path, as the server sends it. */
const answer = (over: Partial<PlaceDetail> = {}) =>
  json(200, placeDetailFixture({ photo: { ...placeFixture().photo, url: "/place-photos/seed-0.jpg" }, ...over }));

async function open(reply: RouteReply, fromList = false) {
  const app = await createTestApp({ me: meFixture(), welcomeSeen: true, routes: { [`GET /api/places/${SLUG}`]: reply } });
  if (fromList) app.queryClient.setQueryData(queryKeys.places(), [placeFixture()]);
  const onOpenEvent = jest.fn();
  const onSeePlaces = jest.fn();
  await render(
    <AppProviders deps={app.deps}>
      <PlaceScreen slug={SLUG} onBack={jest.fn()} onSeePlaces={onSeePlaces} onOpenEvent={onOpenEvent} />
    </AppProviders>,
  );
  return { ...app, onOpenEvent, onSeePlaces };
}

it("shows all a place has, with the photo at the server's address", async () => {
  const app = await open(
    answer({
      heads_up: "Phones stay at the made-up door.",
      official_url: "https://example.com/lake",
      point_source: "osm",
      nearby: EVENTS.slice(0, 1),
    }),
  );
  expect(await screen.findByText("Walk the path once around and sit on a made-up bench.")).toBeOnTheScreen();
  expect(screen.getByRole("header", { name: copy.headsUp })).toBeOnTheScreen();
  expect(screen.getByText("Phones stay at the made-up door.")).toBeOnTheScreen();
  expect(screen.getByText(PLACE_HOURS_NOTE)).toBeOnTheScreen();
  expect(screen.getByTestId("metro-station")).toBeOnTheScreen();
  // A place has no end to get home from, so nothing is said about the last trains.
  expect(screen.queryByText(/last trains/i)).toBeNull();
  const [source] = [screen.getByTestId("poster-photo", { includeHiddenElements: true }).props.source].flat();
  expect(source.uri).toMatch(/^https?:\/\/[^/]+\/place-photos\/seed-0\.jpg$/);
  await fireEvent.press(screen.getByTestId(`event-card-${EVENTS[0]?.id}`));
  expect(app.onOpenEvent).toHaveBeenCalledWith(EVENTS[0]?.id);
});

it("opens the map, the official page and each part of the credit", async () => {
  await open(answer({ official_url: "https://example.com/lake", point_source: "osm" }));
  await fireEvent.press(await screen.findByTestId("place-directions"));
  expect(openMap).toHaveBeenCalledWith(expect.objectContaining({ lat: 17.4352, lng: 78.3676 }), "Seed Lake Path");
  expect(screen.getByText("Photo: Seed Photographer. Cropped and resized.")).toBeOnTheScreen();
  await fireEvent.press(screen.getByTestId("place-official"));
  await fireEvent.press(screen.getByText("CC BY-SA 4.0"));
  await fireEvent.press(screen.getByText(copy.source));
  await fireEvent.press(screen.getByText("© OpenStreetMap contributors"));
  expect(jest.mocked(openInApp).mock.calls.map(([url]) => url)).toEqual([
    "https://example.com/lake",
    "https://creativecommons.org/licenses/by-sa/4.0/",
    "https://commons.wikimedia.org/wiki/File:Seed_lake_path.jpg",
    "https://www.openstreetmap.org/copyright",
  ]);
});

it("leaves out what a place does not have, and keeps the note about hours", async () => {
  await open(answer({ lat: 17.25, lng: 78.2 }));
  expect(await screen.findByText(PLACE_HOURS_NOTE)).toBeOnTheScreen();
  for (const id of ["place-heads-up", "place-official", "place-nearby", "metro-station", "metro-timings"]) {
    expect(screen.queryByTestId(id)).toBeNull();
  }
  expect(screen.queryByText(/OpenStreetMap/)).toBeNull();
});

it("drops an event near it that has begun since", async () => {
  now = Date.parse("2027-06-01T12:00:00+05:30");
  await open(answer({ nearby: EVENTS }));
  await screen.findByTestId("place-directions");
  expect(screen.queryByTestId("place-nearby")).toBeNull();
});

it("shares the public link", async () => {
  const share = jest.spyOn(Share, "share").mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
  await open(answer());
  await fireEvent.press(await screen.findByTestId("share-place"));
  expect(share).toHaveBeenCalledWith({ message: copy.shareMessage("Seed Lake Path", placeFixture().url) });
});

it("draws the top from the list's copy while the rest cannot be read", async () => {
  await open(json(500, { error: "internal" }), true);
  await act(async () => undefined);
  expect(screen.getByText(placeFixture().line)).toBeOnTheScreen();
  expect(screen.getByTestId("place-loading")).toBeOnTheScreen();
});

it("says so when the place is gone, also when the list had it", async () => {
  const app = await open(json(404, { error: "not_found" }), true);
  await fireEvent.press(await screen.findByText(copy.notFound.action));
  expect(app.onSeePlaces).toHaveBeenCalled();
});
