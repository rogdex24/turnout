import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { pressed } from "@turnout/design-tokens";
import { AppState, type AppStateStatus, Linking } from "react-native";
import { EVENTS, eventPage, FIXTURE_NOW } from "@/api/eventFixtures";
import { queryKeys } from "@/api/keys";
import { forgetPlace } from "@/api/location";
import { nativeLocation } from "@/api/locationNative";
import { homeKept } from "@/api/prefs";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { home } from "@/copy/home";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { FILTERS_SETTLE_MS, HomeScreen } from "./HomeScreen";

const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, track: mockTrack, setArea: () => undefined }) }));

// FlashList marks itself loaded from a timer after the first layout. Let that timer run inside act so the update is not stray.
const settle = (ms = 20) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const CARD = "event-card-monsoon-theory";

const realNow = Date.now;
/** The clock runs on from the fixtures' first morning, plus this. */
let later = 0;
beforeEach(() => {
  later = 0;
  const started = realNow();
  jest.spyOn(Date, "now").mockImplementation(() => FIXTURE_NOW + later + realNow() - started);
  mockTrack.mockClear();
});
afterEach(async () => {
  await settle();
  clearTestClients();
  onlineManager.setOnline(true);
  jest.mocked(Date.now).mockRestore();
});

async function open(routes: Record<string, RouteReply | RouteReply[]> = {}, prefs: Record<string, string> = {}) {
  const onOpenEvent = jest.fn();
  const onSearch = jest.fn();
  const me = meFixture({ handle: { state: "approved" } });
  const app = await createTestApp({
    me,
    welcomeSeen: true,
    routes: {
      "GET /api/events": json(200, eventPage(EVENTS)),
      "GET /api/editions/current": json(200, { editions: [] }),
      "GET /api/places": json(200, { places: [] }),
      ...routes,
    },
  });
  for (const [key, value] of Object.entries(prefs)) app.prefs.set(key, value);
  app.queryClient.setQueryData(queryKeys.me(), me);
  await render(
    <AppProviders deps={app.deps}>
      <HomeScreen onOpenEvent={onOpenEvent} onOpenPicks={jest.fn()} onOpenPlaces={jest.fn()} onSearch={onSearch} />
    </AppProviders>,
  );
  await settle();
  return { ...app, onOpenEvent, onSearch };
}

/** The list's pull to refresh, read from the scroll view that holds the header. */
function pull(): { refreshing: boolean; onRefresh: () => void } {
  let node = screen.getByTestId("home-filters").parent;
  while (node && !node.props.refreshControl) node = node.parent;
  return node?.props.refreshControl.props;
}

const eventCalls = (app: { transport: { callsTo: (key: string) => { url: string }[] } }) =>
  app.transport.callsTo("GET /api/events").map((call) => new URL(call.url).searchParams);

const control = () => screen.getByTestId("home-filters").props.accessibilityLabel as string;
const press = async (...ids: string[]) => {
  for (const id of ids) await fireEvent.press(screen.getByTestId(id));
};
const checked = (id: string) => screen.getByTestId(id).props.accessibilityState.checked;
/** Show closes the sheet, which goes down before the list changes. */
const show = async () => {
  await press("filters-show");
  await waitFor(() => expect(screen.queryByTestId("filters-sheet")).toBeNull());
  await settle();
};
const pick = async (...ids: string[]) => {
  await press("home-filters", ...ids);
  await show();
};
const cards = () => EVENTS.map(({ id }) => id).filter((id) => screen.queryByTestId(`event-card-${id}`));

describe("Near me on Home", () => {
  const phone = nativeLocation as jest.Mocked<typeof nativeLocation>;
  const openSettings = jest.spyOn(Linking, "openSettings");
  const granted = { status: "granted", canAskAgain: true } as const;
  const place = {
    "PUT /me/location": json(200, { area: "hitec-city" }),
    "DELETE /me/location": { status: 204, text: "", retryAfter: null },
  };
  const HERE = { lat: 17.450_12, lng: 78.390_04, accuracyM: 20 };
  /** More than 5 km from every fixture. */
  const AWAY = { lat: 17.439_9, lng: 78.498_3, accuracyM: 20 };
  const where = () => press("home-filters", "filter-where");
  /** A phone that answers when told to. */
  const slowPhone = () => {
    let answer: (at: typeof HERE) => void = () => undefined;
    phone.lastKnown.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    return (at = HERE) => act(async () => answer(at));
  };
  const openNear = async () => {
    const app = await open(place);
    await screen.findByTestId(CARD);
    await where();
    await press("area-near");
    await waitFor(() => expect(checked("area-near")).toBe(true));
    await show();
    expect(cards()).toEqual(["monsoon-theory"]);
    return app;
  };

  let heard: ((state: AppStateStatus) => void)[] = [];
  const listen = jest.mocked(AppState.addEventListener).getMockImplementation();
  const back = async () => {
    await act(async () => {
      for (const state of ["background", "active"] as const) for (const listener of heard) listener(state);
    });
    await settle();
  };

  beforeEach(() => {
    heard = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      heard.push(listener as (state: AppStateStatus) => void);
      return { remove: () => undefined };
    });
    forgetPlace();
    openSettings.mockReset().mockResolvedValue(undefined);
    phone.requestPermission.mockClear().mockImplementation(async () => {
      phone.permission.mockResolvedValue(granted);
      return granted;
    });
    phone.lastKnown.mockResolvedValue(HERE);
  });
  afterEach(() => {
    jest.mocked(AppState.addEventListener).mockImplementation(listen);
    phone.permission.mockResolvedValue({ status: "undetermined", canAskAgain: true });
    phone.requestPermission.mockReset().mockResolvedValue({ status: "denied", canAskAgain: false });
    phone.enabled.mockResolvedValue(true);
    phone.lastKnown.mockResolvedValue(null);
  });

  it("asks, then shows what is within 5 km with the distance on each card, and sends the place with no list", async () => {
    const app = await openNear();
    expect(phone.requestPermission).toHaveBeenCalledTimes(1);
    expect(control()).toBe("Showing any date, near you. 1 event within 5 km. Change filters.");
    expect(screen.getByTestId(CARD).props.accessibilityLabel).toContain("1.5 km away");
    expect(eventCalls(app).some((params) => params.has("lat") || params.has("lng"))).toBe(false);
    await pick("filter-where", "area-hitec-city");
    expect(control()).toContain("in Hitec City");
    expect(screen.getByTestId(CARD).props.accessibilityLabel).not.toContain("km away");
  });

  it("prints no distance from a reading that may be far off", async () => {
    phone.lastKnown.mockResolvedValue(null);
    phone.current.mockResolvedValueOnce({ ...HERE, accuracyM: 3000 });
    await openNear();
    expect(screen.getByTestId(CARD).props.accessibilityLabel).not.toContain("km away");
  });

  it("writes the place to no store on the phone, and forgets Near me at the next start", async () => {
    const app = await openNear();
    const writes = [jest.spyOn(app.prefs, "set"), jest.spyOn(app.cacheStore, "set")];
    await pick("price-any", "when-week");
    await act(() => app.queryClient.refetchQueries());
    // The disk cache is written at most once a second.
    await waitFor(() => expect(app.cacheStore.set).toHaveBeenCalled(), { timeout: 3_000 });
    const written = JSON.stringify(writes.flatMap((spy) => spy.mock.calls));
    expect(written).toContain("monsoon-theory");
    expect(written).not.toContain("78.39");
    expect(homeKept(app.prefs).areas).toEqual([]);
  });

  it("follows the person when they come back, and does not count that as a new choice", async () => {
    await openNear();
    await settle(FILTERS_SETTLE_MS + 50);
    forgetPlace();
    phone.lastKnown.mockResolvedValue(AWAY);
    await back();
    expect(control()).toContain("near you. 0 events within 5 km");
    expect(screen.getByText(home.empty.narrowed)).toBeOnTheScreen();
    await settle(FILTERS_SETTLE_MS + 50);
    expect(mockTrack.mock.calls.filter(([name]) => name === "filters_used")).toHaveLength(1);
    await fireEvent.press(screen.getByRole("button", { name: 'Remove "Near you"' }));
    await settle();
    expect(cards()).toHaveLength(5);
  });

  it("finds the person again on a pull to refresh", async () => {
    await openNear();
    forgetPlace();
    phone.lastKnown.mockResolvedValue(AWAY);
    await act(async () => pull().onRefresh());
    await settle();
    expect(control()).toContain("0 events within 5 km");
  });

  it.each([
    ["we may not read the place any more", () => phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false })],
    ["the phone cannot say whether we may", () => phone.permission.mockRejectedValue(new Error("no service"))],
  ])("goes back to anywhere when %s", async (_name, change) => {
    await openNear();
    change();
    await back();
    expect(control()).toContain("any date, anywhere. 5 events");
    expect(screen.getByTestId(CARD).props.accessibilityLabel).not.toContain("km away");
  });

  it("goes back to anywhere when the permission went while the sheet was open", async () => {
    await openNear();
    await press("home-filters", "when-week");
    phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
    await show();
    expect(control()).toContain("next 7 days, anywhere");
  });

  it("keeps the last place when the phone cannot say where it is", async () => {
    await openNear();
    forgetPlace();
    phone.lastKnown.mockResolvedValue(null);
    await back();
    expect(cards()).toEqual(["monsoon-theory"]);
    expect(control()).toContain("near you");
  });

  it("lets an area picked while the phone looks for itself win, on a return and in the sheet", async () => {
    await openNear();
    forgetPlace();
    const answer = slowPhone();
    await back();
    await pick("filter-where", "area-banjara-hills");
    await answer(AWAY);
    expect(control()).toContain("in Banjara Hills");

    forgetPlace();
    const again = slowPhone();
    await where();
    await press("area-near");
    expect(screen.getByTestId("area-near").props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    await press("area-jubilee-hills");
    await again();
    expect(checked("area-near")).toBe(false);
    expect(checked("area-jubilee-hills")).toBe(true);
  });

  it("stops looking when an area is picked or the sheet closes, and says nothing about it later", async () => {
    await open();
    await screen.findByTestId(CARD);
    const answer = slowPhone();
    await where();
    await press("area-near", "area-banjara-hills");
    expect(screen.getByTestId("area-near").props.accessibilityState).toMatchObject({ busy: false, disabled: false });
    phone.enabled.mockResolvedValue(false);
    await answer();
    expect(screen.queryByText(home.near.off)).toBeNull();

    await settle(pressed.againMs);
    await press("area-near");
    expect(await screen.findByText(home.near.off)).toBeOnTheScreen();
    await show();
    await where();
    expect(screen.queryByText(home.near.off)).toBeNull();
  });

  it("changes nothing after a fresh no", async () => {
    phone.requestPermission.mockReset().mockResolvedValue({ status: "denied", canAskAgain: false });
    await open();
    await screen.findByTestId(CARD);
    await where();
    await press("area-near");
    await waitFor(() => expect(screen.getByTestId("area-near").props.accessibilityState.busy).toBe(false));
    expect(phone.requestPermission).toHaveBeenCalledTimes(1);
    expect(openSettings).not.toHaveBeenCalled();
    expect(checked("area-all")).toBe(true);
  });

  it("opens the phone's settings when the phone will not ask again", async () => {
    phone.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
    await open();
    await screen.findByTestId(CARD);
    await where();
    await press("area-near");
    await waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
    expect(phone.requestPermission).not.toHaveBeenCalled();
  });

  it("says when location is off or the place is not found", async () => {
    phone.enabled.mockResolvedValue(false);
    await open();
    await screen.findByTestId(CARD);
    await where();
    await press("area-near");
    expect(await screen.findByText(home.near.off)).toBeOnTheScreen();
    expect(phone.requestPermission).not.toHaveBeenCalled();
    phone.enabled.mockResolvedValue(true);
    phone.lastKnown.mockResolvedValue(null);
    // A row takes one press at a time, so a double tap asks once.
    await settle(pressed.againMs);
    await press("area-near");
    expect(await screen.findByText(home.near.not_found)).toBeOnTheScreen();
    expect(screen.queryByText(home.near.off)).toBeNull();
    expect(checked("area-all")).toBe(true);
  });
});
