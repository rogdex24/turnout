import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import { forgetPlace } from "@/api/location";
import { nativeLocation } from "@/api/locationNative";
import { PLACES } from "@/api/placeFixtures";
import { PREF_KEYS } from "@/api/prefs";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { places as copy } from "@/copy/places";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { NEAR_WAIT_MS, PlacesScreen } from "./PlacesScreen";

const phone = nativeLocation as jest.Mocked<typeof nativeLocation>;
const granted = { status: "granted", canAskAgain: true } as const;
/** At the last of the six, which stand in a line to the north. */
const HERE = { lat: 17.5, lng: 78.3676, accuracyM: 20 };
const settle = (ms = 20) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

let heard: ((state: AppStateStatus) => void)[] = [];
beforeEach(() => {
  heard = [];
  forgetPlace();
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    heard.push(listener as (state: AppStateStatus) => void);
    return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(async () => {
  await settle();
  clearTestClients();
  jest.mocked(phone.permission).mockResolvedValue({ status: "undetermined", canAskAgain: true });
  jest.mocked(phone.lastKnown).mockResolvedValue(null);
  jest.mocked(phone.requestPermission).mockClear();
});

async function open(reply: RouteReply | RouteReply[], yes = false) {
  const app = await createTestApp({ me: meFixture(), welcomeSeen: true, routes: { "GET /api/places": reply } });
  if (yes) {
    app.prefs.set(PREF_KEYS.locationAnswer, "1");
    phone.permission.mockResolvedValue(granted);
  }
  const onOpenPlace = jest.fn();
  const onSeeEvents = jest.fn();
  await render(
    <AppProviders deps={app.deps}>
      <PlacesScreen onBack={jest.fn()} onOpenPlace={onOpenPlace} onSeeEvents={onSeeEvents} />
    </AppProviders>,
  );
  await settle();
  return { ...app, onOpenPlace, onSeeEvents };
}

const all = (list = PLACES) => json(200, { places: list });
const cards = () => screen.getAllByTestId(/^place-card-/).map((card) => String(card.props.testID).replace("place-card-seed-place-", ""));
const label = (n: number) => screen.getByTestId(`place-card-seed-place-${n}`).props.accessibilityLabel;

it("shows the places in the server's order, never asks for location, and opens one", async () => {
  const app = await open(all());
  await screen.findByTestId("place-card-seed-place-1");
  expect(cards().slice(0, 2)).toEqual(["1", "2"]);
  expect(label(1)).toBe("Seed Place 1. By the water, Gachibowli. A made-up path beside a made-up lake.");
  expect(phone.requestPermission).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId("place-card-seed-place-1"));
  expect(app.onOpenPlace).toHaveBeenCalledWith("seed-place-1");
});

it("puts the nearest first with how far it is, and drops the distances when the yes is taken back", async () => {
  phone.lastKnown.mockResolvedValue(HERE);
  await open(all(), true);
  await screen.findByTestId("place-card-seed-place-6");
  const before = cards();
  expect(before.slice(0, 2)).toEqual(["6", "5"]);
  expect(label(6)).toContain("0.1 km");
  phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
  await act(async () => {
    for (const listener of heard) listener("active");
  });
  await settle();
  expect(label(6)).not.toContain("km");
  expect(cards()).toEqual(before);
});

it("does not wait long for a phone that is slow to say where it is, and moves nothing once it does", async () => {
  let answer: (at: typeof HERE) => void = () => undefined;
  phone.lastKnown.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await open(all(), true);
  expect(screen.getByTestId("places-loading")).toBeOnTheScreen();
  await settle(NEAR_WAIT_MS + 50);
  expect(cards().slice(0, 2)).toEqual(["1", "2"]);
  await act(async () => answer(HERE));
  await settle();
  expect(cards().slice(0, 2)).toEqual(["1", "2"]);
});

it("says so when there are none and offers what is on", async () => {
  const app = await open(all([]));
  await fireEvent.press(await screen.findByText(copy.empty.action));
  expect(app.onSeeEvents).toHaveBeenCalled();
});

it("shows the error with a way to try again", async () => {
  let broken = true;
  await open(() => (broken ? json(500, { error: "internal" }) : all()));
  const retry = await screen.findByText(common.retry, {}, { timeout: 8000 });
  broken = false;
  await fireEvent.press(retry);
  await waitFor(() => expect(screen.getByTestId("place-card-seed-place-1")).toBeOnTheScreen(), { timeout: 8000 });
}, 20_000);
