import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { IsFocusedContext } from "expo-router/build/react-navigation/core/useIsFocused";
import { type ReactNode, useEffect, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { collectionFixture, editionFixture } from "@/api/editionFixtures";
import { BEFORE_BREAK_EVENTS, BREAK_EVENTS, BREAK_NOW, EVENTS, eventFixture, eventPage, FIXTURE_NOW } from "@/api/eventFixtures";
import { homeEventsQuery } from "@/api/events";
import { queryKeys } from "@/api/keys";
import { PLACES } from "@/api/placeFixtures";
import { homeKept, PREF_KEYS } from "@/api/prefs";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { filterCopy } from "@/copy/filters";
import { home } from "@/copy/home";
import { search } from "@/copy/search";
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

/** Whether Home is the page in front. */
let setFront: (front: boolean) => void = () => undefined;
function Front({ children }: { children: ReactNode }) {
  const [front, set] = useState(true);
  useEffect(() => {
    setFront = set;
  }, []);
  return <IsFocusedContext value={front}>{children}</IsFocusedContext>;
}

/** `saved` is the event list a former start left on the phone. */
async function open(routes: Record<string, RouteReply | RouteReply[]> = {}, prefs: Record<string, string> = {}, saved?: typeof EVENTS) {
  const onOpenEvent = jest.fn();
  const onOpenPicks = jest.fn();
  const onOpenPlaces = jest.fn();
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
  if (saved) app.queryClient.setQueryData(homeEventsQuery(app.deps.api).queryKey, saved);
  await render(
    <AppProviders deps={app.deps}>
      <Front>
        <HomeScreen onOpenEvent={onOpenEvent} onOpenPicks={onOpenPicks} onOpenPlaces={onOpenPlaces} onSearch={onSearch} />
      </Front>
    </AppProviders>,
  );
  await settle();
  return { ...app, onOpenEvent, onOpenPicks, onOpenPlaces, onSearch };
}

/** A reply that waits until `release` is called. */
function heldReply(reply: Awaited<ReturnType<typeof json>>) {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { reply: () => held.then(() => reply), release: () => act(async () => release()) };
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

describe("HomeScreen", () => {
  it("shows the skeleton while the list loads, then the events by day", async () => {
    const first = heldReply(json(200, eventPage(EVENTS)));
    await open({ "GET /api/events": first.reply });
    expect(screen.getByTestId("home-loading")).toBeOnTheScreen();
    await press("home-filters");
    expect(screen.queryByTestId("filters-sheet")).toBeNull();
    await first.release();
    expect(await screen.findByTestId(CARD)).toBeOnTheScreen();
    expect(screen.queryByTestId("home-loading")).toBeNull();
    expect(screen.getByRole("header", { name: home.title })).toBeOnTheScreen();
    expect(cards()).toHaveLength(5);
  });

  it("reads the whole list once, page after page, without a token or a filter", async () => {
    const app = await open({
      "GET /api/events": [json(200, eventPage(EVENTS.slice(0, 2), "c2")), json(200, eventPage(EVENTS.slice(1), null))],
    });
    await screen.findByTestId(CARD);
    expect(cards()).toHaveLength(5);
    expect(eventCalls(app).map((params) => params.get("cursor"))).toEqual([null, "c2"]);
    expect([...(eventCalls(app)[0]?.keys() ?? [])].sort()).toEqual(["from", "limit", "to"]);
    const call = app.transport.callsTo("GET /api/events")[0] as unknown as { headers: Record<string, string> };
    expect(call.headers.authorization).toBeUndefined();
    await pick("price-low");
    expect(eventCalls(app)).toHaveLength(2);
  });

  it("opens on a wider time when this weekend has little left, and says so", async () => {
    await open();
    await screen.findByTestId(CARD);
    expect(control()).toBe("Showing any date, anywhere. 5 events in Hyderabad. Change filters.");
    expect(screen.getByTestId("home-few")).toHaveTextContent("Only 5 events left for this weekend, so this shows every date.");
  });

  it("opens on this weekend when it has enough,", async () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      eventFixture({ id: `e${index}`, starts_at_local: `2026-10-31T${10 + index}:00:00+05:30` }),
    );
    await open({ "GET /api/events": json(200, eventPage(many)) });
    await waitFor(() => expect(control()).toContain("this weekend, anywhere. 12 events"));
    expect(screen.queryByTestId("home-few")).toBeNull();
  });

  it("filters from the sheet: each option says what it leaves, and nothing changes before Show", async () => {
    await open();
    await screen.findByTestId(CARD);
    await press("home-filters", "price-low");
    expect(screen.getByTestId("price-low").props.accessibilityLabel).toBe("Up to ₹500, 2 events");
    expect(checked("price-low")).toBe(true);
    expect(control()).toContain("5 events");
    await press("filter-kinds", "kind-comedy", "filters-back");
    expect(screen.getByTestId("filters-show")).toHaveTextContent(filterCopy.show(1));
    await show();
    expect(cards()).toEqual(["open-mic"]);
    expect(control()).toBe("Showing any date, anywhere, Comedy, Up to ₹500. 1 event in Hyderabad. Change filters.");
    await press("token-kinds");
    await settle();
    expect(cards()).toEqual(["biryani-wars", "open-mic"]);
    await press("token-price");
    await settle();
    expect(cards()).toHaveLength(5);
  });

  it("closing the sheet changes nothing, and Clear all in it starts over", async () => {
    await open();
    await screen.findByTestId(CARD);
    await press("home-filters", "price-free", "filters-scrim");
    await waitFor(() => expect(screen.queryByTestId("filters-sheet")).toBeNull());
    expect(cards()).toHaveLength(5);
    await press("home-filters", "price-free", "filters-clear");
    expect(checked("price-any")).toBe(true);
    await show();
    expect(cards()).toHaveLength(5);
  });

  it("offers no area without events, and adds up the ones picked", async () => {
    await open();
    await screen.findByTestId(CARD);
    await press("home-filters", "filter-where");
    expect(screen.queryByTestId("area-gachibowli")).toBeNull();
    await press("area-banjara-hills", "area-jubilee-hills");
    await show();
    expect(cards()).toEqual(["biryani-wars", "telugu-standup", "open-mic", "jazz-night"]);
    expect(control()).toContain("in Banjara Hills and Jubilee Hills");
  });

  it("remembers the area and the price for the next start, and not the time or the kind", async () => {
    const first = await open();
    await screen.findByTestId(CARD);
    await pick("when-tomorrow", "filter-where", "area-banjara-hills", "filters-back", "filter-kinds", "kind-theatre");
    expect(homeKept(first.prefs)).toEqual({ areas: ["banjara-hills"], price: "any" });
    const saved = first.prefs.getString(PREF_KEYS.homeKept) ?? "";
    await screen.unmount();
    await open({}, { [PREF_KEYS.homeKept]: saved });
    await waitFor(() => expect(cards()).toEqual(["biryani-wars", "open-mic"]));
    expect(screen.queryByTestId("home-reset")).toBeNull();
    // A prompt is a look around: it is not remembered.
    expect(control()).toContain("any date, in Banjara Hills");
  });

  it("reads a kept choice that makes no sense as none", async () => {
    await open({}, { [PREF_KEYS.homeKept]: '{"areas":7}' });
    await waitFor(() => expect(cards()).toHaveLength(5));
  });

  it("starts from a prompt, which keeps nothing for another day", async () => {
    const tonight = ["18", "19", "20"].map((hour) => eventFixture({ id: `t${hour}`, starts_at_local: `2026-10-30T${hour}:00:00+05:30` }));
    const app = await open({ "GET /api/events": json(200, eventPage([...tonight, ...EVENTS.slice(1)])) });
    await waitFor(() => expect(screen.getByTestId("prompt-tonight").props.accessibilityLabel).toContain("3 events"));
    await press("prompt-tonight");
    await settle();
    expect(control()).toContain("tonight, anywhere. 3 events");
    expect(app.prefs.getString(PREF_KEYS.homeKept)).toBeUndefined();
    expect(screen.queryByTestId("prompt-tonight")).toBeNull();
  });

  it("forgets a choice of today when the day is over", async () => {
    const every = jest.spyOn(global, "setInterval");
    await open();
    await screen.findByTestId(CARD);
    await pick("when-today");
    expect(cards()).toEqual(["monsoon-theory"]);
    later = 24 * 60 * 60_000;
    const [tick] = every.mock.calls.find(([, ms]) => ms === 60_000) ?? [];
    await act(async () => tick?.());
    expect(control()).toContain("any date, anywhere. 4 events");
    every.mockRestore();
  });

  it("names the choice that empties the list once its last event begins, and lets go of it", async () => {
    const every = jest.spyOn(global, "setInterval");
    await open();
    await screen.findByTestId(CARD);
    await pick("when-today");
    later = 12 * 60 * 60_000;
    const [tick] = every.mock.calls.find(([, ms]) => ms === 60_000) ?? [];
    await act(async () => tick?.());
    expect(screen.getByText(home.empty.without("Today", 4))).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(home.empty.drop("Today")));
    await settle();
    expect(cards()).toHaveLength(4);
    every.mockRestore();
  });

  it("says so when there are no events, with no filter to clear", async () => {
    await open({ "GET /api/events": json(200, eventPage([])) });
    expect(await screen.findByText(home.empty.title)).toBeOnTheScreen();
    expect(screen.getByText(home.empty.body)).toBeOnTheScreen();
    expect(screen.queryByText(home.empty.clear)).toBeNull();
  });

  it("keeps trade fairs behind one row at the end, and out of the count", async () => {
    const fair = eventFixture({ id: "fair", title: "Property expo", tags: ["audience:trade"] });
    await open({ "GET /api/events": json(200, eventPage([...EVENTS, fair])) });
    await screen.findByTestId(CARD);
    expect(control()).toContain("5 events");
    expect(screen.queryByTestId("event-card-fair")).toBeNull();
    await press("home-trade");
    expect(screen.getByTestId("event-card-fair")).toBeOnTheScreen();
  });

  it("folds events at one place and time behind the first, and unfolds them", async () => {
    const twins = ["a", "b", "c"].map((id) => eventFixture({ id, title: `Table ${id}` }));
    await open({ "GET /api/events": json(200, eventPage(twins)) });
    await screen.findByTestId("event-card-a");
    expect(control()).toContain("3 events");
    expect(screen.queryByTestId("event-card-b")).toBeNull();
    await press("more-a");
    expect(screen.getByTestId("event-card-b")).toBeOnTheScreen();
    expect(screen.getByTestId("event-card-c")).toBeOnTheScreen();
  });

  it("never puts a count of people on a card, and shows the host and the newcomer badges", async () => {
    await open();
    const label = (await screen.findByTestId(CARD)).props.accessibilityLabel;
    expect(label).not.toMatch(/looking|going|interested|people/i);
    expect(label).toContain("Hosted by Monsoon Collective");
    expect(label).toContain("Solo-friendly, Beginner-friendly");
  });

  it("opens an event with its id, and search from its button", async () => {
    const { onOpenEvent, onSearch } = await open();
    await fireEvent.press(await screen.findByTestId("event-card-telugu-standup"));
    expect(onOpenEvent).toHaveBeenCalledWith("telugu-standup");
    await fireEvent.press(screen.getByRole("button", { name: search.open }));
    expect(onSearch).toHaveBeenCalledTimes(1);
  });

  it("counts the filters in use by name once a choice has stood for a second, with how many events it found", async () => {
    const app = await open();
    await screen.findByTestId(CARD);
    await settle(FILTERS_SETTLE_MS + 50);
    expect(mockTrack).not.toHaveBeenCalled();
    await pick("price-low", "filter-where", "area-banjara-hills");
    await settle(FILTERS_SETTLE_MS + 50);
    expect(mockTrack.mock.calls).toEqual([["filters_used", { filters: "area,price", results: 2 }]]);
    // The same choice read again is not a second use, and no filter at all is none.
    await act(() => app.queryClient.refetchQueries());
    await press("token-price");
    await pick("filter-where", "area-all");
    await settle(FILTERS_SETTLE_MS + 50);
    expect(mockTrack).toHaveBeenCalledTimes(1);
  });

  it("still shows a kept area that has no events, ticked, and clears it with the rest", async () => {
    const paid = EVENTS.map((event) => ({ ...event, is_free: false, price_min: 900 }));
    await open(
      { "GET /api/events": json(200, eventPage(paid)) },
      { [PREF_KEYS.homeKept]: JSON.stringify({ areas: ["uppal"], price: "free" }) },
    );
    expect(control()).toContain("in Uppal");
    await press("home-filters", "filter-where");
    expect(checked("area-uppal")).toBe(true);
    await press("filters-scrim");
    await waitFor(() => expect(screen.queryByTestId("filters-sheet")).toBeNull());
    await fireEvent.press(screen.getByRole("button", { name: home.empty.clear }));
    await settle();
    expect(control()).toContain("anywhere. 5 events");
    expect(screen.queryByTestId("home-reset")).toBeNull();
  });

  it("closes the sheet when a page opens over Home, so it does not stand on top of it", async () => {
    await open();
    await screen.findByTestId(CARD);
    await press("home-filters");
    expect(screen.getByTestId("filters-sheet")).toBeOnTheScreen();
    await act(() => setFront(false));
    expect(screen.queryByTestId("filters-sheet")).toBeNull();
    await act(() => setFront(true));
    expect(screen.queryByTestId("filters-sheet")).toBeNull();
  });

  describe("reading the list", () => {
    it("shows a plain error with Try again, keeps it up while it tries, and then the list", async () => {
      const second = heldReply(json(200, eventPage(EVENTS)));
      await open({ "GET /api/events": [json(400, { error: "bad" }), second.reply] });
      expect(await screen.findByText(common.errorGeneric)).toBeOnTheScreen();
      // There is nothing to filter, and nothing to say about it.
      expect(screen.queryByTestId("home-filters")).toBeNull();
      const retry = () => screen.getByRole("button", { name: common.retry });
      await fireEvent.press(retry());
      await waitFor(() => expect(retry().props.accessibilityState).toMatchObject({ busy: true }));
      expect(screen.queryByTestId("home-loading")).toBeNull();
      await second.release();
      expect(await screen.findByTestId(CARD)).toBeOnTheScreen();
      expect(screen.queryByText(common.errorGeneric)).toBeNull();
      expect(screen.getByTestId("home-filters").props.accessibilityState).toEqual({ disabled: false });
    });

    it("says offline when there is no list yet, and shows it once the network is back", async () => {
      const app = await open({ "GET /api/events": new TypeError("Network request failed") });
      expect(await screen.findByText(common.errorOffline, {}, { timeout: 5_000 })).toBeOnTheScreen();
      app.transport.set("GET /api/events", json(200, eventPage(EVENTS)));
      await act(async () => app.deps.connectivity.report(true));
      expect(await screen.findByTestId(CARD)).toBeOnTheScreen();
    });

    it("spins only for a pull, and stops when the read fails", async () => {
      const pulled = heldReply(json(400, { error: "bad" }));
      const background = heldReply(json(200, eventPage(EVENTS)));
      const app = await open({ "GET /api/events": [json(200, eventPage(EVENTS)), background.reply, pulled.reply] });
      await screen.findByTestId(CARD);
      await act(async () => void app.queryClient.invalidateQueries({ queryKey: queryKeys.eventsHome() }));
      expect(eventCalls(app)).toHaveLength(2);
      expect(pull().refreshing).toBe(false);
      await background.release();
      await act(async () => pull().onRefresh());
      expect(pull().refreshing).toBe(true);
      await pulled.release();
      await waitFor(() => expect(pull().refreshing).toBe(false));
      expect(screen.getByTestId(CARD)).toBeOnTheScreen();
    });

    it("stops the spinner offline, and the read that resumes later does not show it", async () => {
      const app = await open({ "GET /api/events": [json(200, eventPage(EVENTS)), new TypeError("Network request failed")] });
      await screen.findByTestId(CARD);
      await act(async () => pull().onRefresh());
      await waitFor(() => expect(pull().refreshing).toBe(false), { timeout: 5_000 });
      const resumed = heldReply(json(200, eventPage(EVENTS)));
      app.transport.set("GET /api/events", resumed.reply);
      const before = eventCalls(app).length;
      await act(async () => app.deps.connectivity.report(true));
      await waitFor(() => expect(eventCalls(app).length).toBeGreaterThan(before));
      expect(pull().refreshing).toBe(false);
      await resumed.release();
    });

    it("reads the offline bar from the connection", async () => {
      const app = await open();
      await screen.findByTestId(CARD);
      expect(screen.queryByText(common.offlineBar)).toBeNull();
      await act(async () => app.deps.connectivity.report(false));
      // The bar waits before it shows, so one failed request does not move the page.
      expect(await screen.findByText(common.offlineBar, {}, { timeout: 3000 })).toBeOnTheScreen();
      await act(async () => app.deps.connectivity.report(true));
    });
  });
});

describe("the picks", () => {
  const PICKS = "edition-weekend-2026-10-30";
  const editions = (list = [editionFixture()]) => json(200, { editions: list });
  const card = () => screen.queryByTestId(PICKS);
  // Five events are too few for a weekend, so Home opens on any date. The card is there on that too.
  it("stand over the list with their count, and open", async () => {
    const app = await open({ "GET /api/editions/current": editions() });
    expect(await screen.findByTestId(PICKS)).toHaveProp(
      "accessibilityLabel",
      "Five for the weekend. Fri 30 Oct to Sun 1 Nov. Picked by hand. Opens the list.",
    );
    await press(PICKS);
    expect(app.onOpenPicks).toHaveBeenCalledWith("weekend-2026-10-30");
  });

  it("leave no trace when there are none, and when they cannot be read", async () => {
    await open({ "GET /api/editions/current": editions([]) });
    await screen.findByTestId(CARD);
    expect(card()).toBeNull();
    await screen.unmount();
    await open({ "GET /api/editions/current": json(500, { error: "internal" }) });
    expect(await screen.findByTestId(CARD)).toBeOnTheScreen();
    expect(card()).toBeNull();
    expect(screen.queryByText(common.offlineBar)).toBeNull();
  });

  /** Home with its rows in view and an answer that has not come. */
  const openLate = async () => {
    const late = heldReply(await editions());
    const app = await open({ "GET /api/editions/current": late.reply });
    await screen.findByTestId(CARD);
    // The slowest entrance there is, then the wait of the rows. Two steps, because act draws only at its end.
    await settle(1_500);
    await settle(450);
    return { app, late };
  };

  it("that come after the list wait until the list is out of sight", async () => {
    const { late } = await openLate();
    await late.release();
    await settle();
    expect(card()).toBeNull();
    await act(async () => setFront(false));
    expect(card()).toBeOnTheScreen();
    await act(async () => setFront(true));
    expect(card()).toBeOnTheScreen();
  });

  it("are there on the first look over a list saved on the phone, when they come before its rows show", async () => {
    const late = heldReply(await editions());
    await open({ "GET /api/editions/current": late.reply }, {}, EVENTS);
    expect(screen.getByTestId(CARD)).toBeOnTheScreen();
    expect(card()).toBeNull();
    await late.release();
    expect(await screen.findByTestId(PICKS)).toBeOnTheScreen();
  });

  it("take their place while the app is behind another one", async () => {
    const heard: ((state: AppStateStatus) => void)[] = [];
    const listen = jest.mocked(AppState.addEventListener).getMockImplementation();
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      heard.push(listener as (state: AppStateStatus) => void);
      return { remove: () => undefined };
    });
    try {
      const { late } = await openLate();
      await late.release();
      await settle();
      expect(card()).toBeNull();
      await act(async () => heard.forEach((listener) => void listener("background")));
      expect(card()).toBeOnTheScreen();
    } finally {
      jest.mocked(AppState.addEventListener).mockImplementation(listen);
    }
  });

  it("come with a pull, also when they are the last to answer", async () => {
    const { app, late } = await openLate();
    await late.release();
    const again = heldReply(await editions());
    app.transport.set("GET /api/editions/current", again.reply);
    await act(async () => pull().onRefresh());
    await waitFor(() => expect(eventCalls(app)).toHaveLength(2));
    await settle();
    expect(pull().refreshing).toBe(true);
    await again.release();
    await waitFor(() => expect(pull().refreshing).toBe(false));
    expect(card()).toBeOnTheScreen();
  });

  it("show for someone whose area and price Home remembers", async () => {
    await open({ "GET /api/editions/current": editions() }, { [PREF_KEYS.homeKept]: '{"areas":["banjara-hills"],"price":"any"}' });
    expect(await screen.findByTestId(PICKS)).toBeOnTheScreen();
  });

  it("go while a filter of the person's own is on", async () => {
    await open({ "GET /api/editions/current": editions() });
    await screen.findByTestId(PICKS);
    await pick("price-low");
    expect(card()).toBeNull();
  });
});

describe("a holiday break", () => {
  const HOLIDAY = "home-holiday";
  const EVENTS_THEN = { "GET /api/events": json(200, eventPage(BREAK_EVENTS)) };
  const card = () => screen.queryByTestId(HOLIDAY);
  beforeEach(() => {
    later = BREAK_NOW - FIXTURE_NOW;
  });

  it("has a card with what is on, and a tap lists just that", async () => {
    await open({
      "GET /api/events": json(200, eventPage(BEFORE_BREAK_EVENTS)),
    });
    expect(await screen.findByTestId(HOLIDAY)).toHaveProp(
      "accessibilityLabel",
      "In Hyderabad for Sankranti? 5 events listed, Thu 14 to Sun 17 Jan. Shows them.",
    );
    await press(HOLIDAY);
    await settle();
    expect(control()).toContain("sankranti break, anywhere. 5 events");
    expect(card()).toBeNull();
    expect(screen.queryByTestId("event-card-sooner")).toBeNull();
    await press("home-reset");
    await settle();
    expect(control()).toContain("any date, anywhere. 6 events");
    expect(card()).toBeOnTheScreen();
  });

  it("is one choice in the sheet, which comes a week before the card", async () => {
    later -= 5 * 24 * 60 * 60_000;
    await open(EVENTS_THEN);
    await screen.findByTestId(CARD);
    expect(card()).toBeNull();
    await press("home-filters");
    expect(screen.getByTestId("when-holiday")).toHaveProp("accessibilityLabel", "Sankranti, 14 to 17 Jan, 5 events");
    await press("when-holiday");
    expect(checked("when-holiday")).toBe(true);
    expect(checked("when-any")).toBe(false);
    await show();
    expect(control()).toContain("sankranti break, anywhere. 5 events");
  });

  it("is nowhere on Home when none is near", async () => {
    later = 0;
    await open();
    await screen.findByTestId(CARD);
    expect(card()).toBeNull();
    await press("home-filters");
    expect(screen.queryByTestId("when-holiday")).toBeNull();
  });

  it("leaves its place to a collection of those days, also while Home opens on this weekend", async () => {
    const weekend = Array.from({ length: 10 }, (_, n) => eventFixture({ id: `now-${n}`, starts_at_local: "2027-01-03T19:00:00+05:30" }));
    const kites = collectionFixture({
      first_day: "2027-01-14",
      last_day: "2027-01-17",
      items: BREAK_EVENTS.map((event) => ({ event, line: "A made-up line." })),
    });
    await open({
      "GET /api/events": json(200, eventPage([...weekend, ...BREAK_EVENTS])),
      "GET /api/editions/current": json(200, { editions: [kites] }),
    });
    expect(await screen.findByTestId("edition-festival-of-lamps")).toBeOnTheScreen();
    expect(control()).toContain("this weekend, anywhere. 10 events");
    expect(card()).toBeNull();
  });

  it("does not come into a list that is on screen, and is there after a pull", async () => {
    const few = BEFORE_BREAK_EVENTS.slice(0, 3);
    const app = await open({ "GET /api/events": json(200, eventPage(few)) });
    await screen.findByTestId(CARD);
    await settle(1_500);
    await settle(450);
    await act(async () => void app.queryClient.setQueryData(homeEventsQuery(app.deps.api).queryKey, BEFORE_BREAK_EVENTS));
    await settle();
    expect(control()).toContain("6 events");
    expect(card()).toBeNull();
    app.transport.set("GET /api/events", json(200, eventPage(BEFORE_BREAK_EVENTS)));
    await act(async () => pull().onRefresh());
    await waitFor(() => expect(pull().refreshing).toBe(false));
    expect(card()).toBeOnTheScreen();
  });

  it("goes with the day it was chosen on, so a break that is over leaves no filter behind", async () => {
    later = Date.parse("2027-01-17T09:00:00+05:30") - FIXTURE_NOW;
    const every = jest.spyOn(global, "setInterval");
    const next = eventFixture({ id: "next", starts_at_local: "2027-01-20T19:00:00+05:30" });
    await open({ "GET /api/events": json(200, eventPage([...BREAK_EVENTS, next])) });
    await screen.findByTestId("event-card-next");
    await press("home-filters");
    expect(screen.getByTestId("when-holiday")).toHaveProp("accessibilityLabel", "Sankranti, 17 Jan, 2 events");
    await press("when-holiday");
    await show();
    later += 24 * 60 * 60_000;
    const [tick] = every.mock.calls.find(([, ms]) => ms === 60_000) ?? [];
    await act(async () => tick?.());
    expect(control()).toContain("any date, anywhere. 1 event");
    every.mockRestore();
  });
});

describe("the way to the places", () => {
  const places = (list = PLACES) => json(200, { places: list });
  const row = () => screen.queryByTestId("home-places");

  it("stands after the prompts and opens them", async () => {
    const app = await open({ "GET /api/places": places() });
    expect(await screen.findByTestId("home-places")).toHaveProp("accessibilityLabel", "Places to go on your own. No event needed.");
    await fireEvent.press(screen.getByTestId("home-places"));
    expect(app.onOpenPlaces).toHaveBeenCalled();
  });

  it("is not there with fewer than six, nor when they cannot be read", async () => {
    await open({ "GET /api/places": places(PLACES.slice(1)) });
    await screen.findByTestId(CARD);
    expect(row()).toBeNull();
    await screen.unmount();
    await open({ "GET /api/places": json(500, { error: "internal" }) });
    expect(await screen.findByTestId(CARD)).toBeOnTheScreen();
    expect(row()).toBeNull();
  });

  it("waits until the list is out of sight when it comes late", async () => {
    const late = heldReply(await places());
    await open({ "GET /api/places": late.reply });
    await screen.findByTestId(CARD);
    await settle(1_500);
    await settle(450);
    await late.release();
    await settle();
    expect(row()).toBeNull();
    await act(async () => setFront(false));
    expect(row()).toBeOnTheScreen();
  });
});
