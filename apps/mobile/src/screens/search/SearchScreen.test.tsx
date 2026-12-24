import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { type SearchLog, searchLogSchema } from "@turnout/contract/app/stats";
import type { ApiEvent } from "@turnout/contract/events";
import { EVENTS, eventPage } from "@/api/eventFixtures";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { search } from "@/copy/search";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture, type TestApp } from "@/providers/testing";
import { SEARCH_AFTER_MS, SearchScreen } from "./SearchScreen";
import { SEARCH_SETTLE_MS } from "./useSearchLog";

const mockTrack = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, track: mockTrack, setArea: () => undefined }) }));

beforeEach(() => {
  mockTrack.mockClear();
  jest.useFakeTimers();
});
afterEach(async () => {
  await pass(20);
  clearTestClients();
  jest.useRealTimers();
});

/** Lets time pass. The screen draws when `act` ends, so the short second step is for what the first one set off. */
async function pass(ms: number) {
  await act(() => jest.advanceTimersByTimeAsync(ms));
  await act(() => jest.advanceTimersByTimeAsync(5));
}

const answer = (events: ApiEvent[], match: "exact" | "closest" = "exact") => json(200, { ...eventPage(events), match });
/** What the catalogue finds for each text; nothing for any other. */
const finds =
  (found: Record<string, ReturnType<typeof answer> | Error>): RouteReply =>
  (request) =>
    found[new URL(request.url).searchParams.get("q") ?? ""] ?? answer([], "closest");

async function open(reply: RouteReply = finds({})) {
  const onOpenEvent = jest.fn();
  const app = await createTestApp({ me: meFixture(), welcomeSeen: true, routes: { "GET /api/events": reply } });
  const at = (front: boolean) => (
    <AppProviders deps={app.deps}>
      <SearchScreen onBack={jest.fn()} onOpenEvent={onOpenEvent} front={front} />
    </AppProviders>
  );
  const { unmount, rerender } = await render(at(true));
  await pass(20);
  return { ...app, onOpenEvent, inFront: (front: boolean) => rerender(at(front)), leave: () => act(async () => unmount()) };
}

const field = () => screen.getByTestId("search-input");
const type = (text: string) => fireEvent.changeText(field(), text);
/** Types a text and waits until its results are on screen, short of the time that counts it. */
async function lookFor(text: string) {
  await type(text);
  await pass(SEARCH_AFTER_MS);
}
const asked = (app: TestApp) => app.transport.callsTo("GET /api/events").map((call) => new URL(call.url).searchParams.get("q"));
/** The searches sent to our own server so far, each checked against the contract. */
async function counted(app: TestApp): Promise<SearchLog[]> {
  await act(() => app.deps.stats.flush());
  return app.transport
    .callsTo("POST /stats")
    .flatMap((call) => JSON.parse(call.body ?? "").searches as unknown[])
    .map((row) => searchLogSchema.parse(row));
}
const searches = () => mockTrack.mock.calls.filter(([name]) => name === "searched").map(([, props]) => props);
const CATALOGUE = { comedy: answer(EVENTS.slice(2, 4)), "comedy open": answer(EVENTS.slice(3, 4)), jazz: answer(EVENTS.slice(4, 5)) };

/** "comedy" is answered at once. Any other text waits for `release`, and then finds the jazz night. */
async function openHeld() {
  let answerNow: () => void = () => undefined;
  const held = () =>
    new Promise<ReturnType<typeof answer>>((resolve) => {
      answerNow = () => resolve(CATALOGUE.jazz);
    });
  const app = await open((request) => (request.url.endsWith("q=comedy") ? CATALOGUE.comedy : held()));
  const release = async () => {
    answerNow();
    await pass(20);
  };
  return { ...app, release };
}

describe("asking", () => {
  it("shows the help line, and asks once, 300 ms after the last key", async () => {
    const app = await open(finds(CATALOGUE));
    expect(screen.getByText(search.help)).toBeOnTheScreen();
    expect(field().props.autoFocus).toBe(true);
    for (const text of ["c", "co", "com", "comedy "]) {
      await type(text);
      await pass(100);
    }
    expect(asked(app)).toEqual([]);
    expect(screen.getByTestId("search-loading")).toBeOnTheScreen();
    await pass(SEARCH_AFTER_MS);
    expect(asked(app)).toEqual(["comedy"]);
    expect(screen.getByText("2 events")).toBeOnTheScreen();
    expect(screen.queryByText(search.help)).toBeNull();
  });

  it("asks for nothing under two letters", async () => {
    const app = await open();
    await lookFor(" j ");
    expect(asked(app)).toEqual([]);
    expect(screen.getByText(search.help)).toBeOnTheScreen();
  });

  it("lists the events in the server's order, each with its date", async () => {
    await open(finds({ comedy: answer([EVENTS[3], EVENTS[0], EVENTS[2]] as ApiEvent[]) }));
    await lookFor("comedy");
    expect(screen.getAllByTestId(/^event-card-(?!host)/).map((card) => card.props.testID)).toEqual([
      "event-card-open-mic",
      "event-card-monsoon-theory",
      "event-card-telugu-standup",
    ]);
    expect(screen.getByText("Sun 1 Nov, 6:00 PM")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-day")).toBeNull();
  });

  it("keeps the last results up while the next ones load, but not those from before the field was cleared", async () => {
    const { release } = await openHeld();
    await lookFor("comedy");
    await lookFor("comedy open");
    expect(screen.getByTestId("event-card-telugu-standup")).toBeOnTheScreen();
    await release();
    expect(screen.queryByTestId("event-card-telugu-standup")).toBeNull();
    expect(screen.getByTestId("event-card-jazz-night")).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId("search-clear"));
    expect(field().props.value).toBe("");
    expect(screen.getByText(search.help)).toBeOnTheScreen();
    expect(screen.queryByTestId("search-clear")).toBeNull();
    await pass(SEARCH_AFTER_MS);
    await lookFor("yoga");
    expect(screen.queryByTestId("event-card-jazz-night")).toBeNull();
    expect(screen.getByTestId("search-loading")).toBeOnTheScreen();
    await release();
  });

  it("asks at once when Search is pressed", async () => {
    const app = await open(finds(CATALOGUE));
    await type("comedy");
    await fireEvent(field(), "submitEditing");
    await pass(20);
    expect(asked(app)).toEqual(["comedy"]);
  });

  it("says when these are only near misses, and when there is nothing at all", async () => {
    await open(finds({ comdy: answer(EVENTS.slice(2, 3), "closest") }));
    await lookFor("comdy");
    expect(screen.getByText(search.closest)).toBeOnTheScreen();
    expect(screen.getByTestId("event-card-telugu-standup")).toBeOnTheScreen();
    await lookFor("falconry");
    expect(screen.getByText(search.empty.title)).toBeOnTheScreen();
    expect(screen.getByText(search.empty.body)).toBeOnTheScreen();
  });

  it("says so without a network, not the last results under the new text, and Try again asks again", async () => {
    const app = await open(finds({ ...CATALOGUE, yoga: new Error("no network") }));
    await lookFor("comedy");
    await lookFor("yoga");
    await pass(5_000);
    expect(screen.getByText(common.errorOffline)).toBeOnTheScreen();
    expect(screen.queryByTestId("event-card-telugu-standup")).toBeNull();
    app.transport.set("GET /api/events", CATALOGUE.jazz);
    await act(async () => app.deps.connectivity.report(true));
    await fireEvent.press(screen.getByText(common.retry));
    await pass(20);
    expect(screen.getByTestId("event-card-jazz-night")).toBeOnTheScreen();
  });

  it("shows a plain error when the server fails", async () => {
    await open(json(400, { error: "bad" }));
    await lookFor("comedy");
    expect(screen.getByText(common.errorGeneric)).toBeOnTheScreen();
  });
});

describe("counting", () => {
  it("counts a search once its results have stood for a second, and not the words on the way", async () => {
    const app = await open(finds({ ...CATALOGUE, come: answer(EVENTS) }));
    await lookFor("come");
    await pass(SEARCH_SETTLE_MS - 100);
    await lookFor("comedy");
    expect(await counted(app)).toEqual([]);
    await pass(SEARCH_SETTLE_MS);
    expect(await counted(app)).toEqual([{ id: expect.any(String), text: "comedy", results: 2, openedEventId: null }]);
    expect(searches()).toEqual([]);
  });

  it("keeps one id while the person types on and opens an event, and says how it ended when they leave", async () => {
    const app = await open(finds(CATALOGUE));
    await lookFor("comedy");
    await pass(SEARCH_SETTLE_MS);
    await lookFor("comedy open");
    await fireEvent.press(screen.getByTestId("event-card-open-mic"));
    expect(app.onOpenEvent).toHaveBeenCalledWith("open-mic");
    // Time on the event's page is not another search.
    await pass(10_000);
    const rows = await counted(app);
    expect(new Set(rows.map((row) => row.id)).size).toBe(1);
    expect(rows.at(-1)).toMatchObject({ text: "comedy open", results: 1, openedEventId: "open-mic" });
    expect(searches()).toEqual([]);
    await app.leave();
    expect(searches()).toEqual([{ text: "comedy open", results: 1, opened: true }]);
    expect(await counted(app)).toHaveLength(rows.length);
  });

  it("counts the text whose results were tapped, when the next ones are still loading", async () => {
    const app = await openHeld();
    await lookFor("comedy");
    await lookFor("comedy open mic");
    await fireEvent.press(screen.getByTestId("event-card-telugu-standup"));
    expect(await counted(app)).toMatchObject([{ text: "comedy", results: 2, openedEventId: "telugu-standup" }]);
    await app.release();
  });

  it.each(["stays away", "comes back"])(
    "counts no other search for an answer that arrives after an event was opened, when the person %s",
    async (then) => {
      const app = await openHeld();
      await lookFor("comedy");
      // Not typed on: as another search it would have a row of its own.
      await lookFor("jazz");
      await fireEvent.press(screen.getByTestId("event-card-telugu-standup"));
      await app.inFront(false);
      await app.release();
      await pass(SEARCH_SETTLE_MS);
      if (then === "comes back") {
        await app.inFront(true);
        expect(screen.getByTestId("event-card-jazz-night")).toBeOnTheScreen();
        await pass(SEARCH_SETTLE_MS);
      }
      await app.leave();
      expect(await counted(app)).toMatchObject([{ text: "comedy", results: 2, openedEventId: "telugu-standup" }]);
      expect(searches()).toEqual([{ text: "comedy", results: 2, opened: true }]);
    },
  );

  it("begins another search when the person types on after they opened an event, and keeps one for a second event of the same list", async () => {
    const app = await open(finds(CATALOGUE));
    await lookFor("comedy");
    await fireEvent.press(screen.getByTestId("event-card-telugu-standup"));
    await fireEvent.press(screen.getByTestId("event-card-open-mic"));
    await lookFor("comedy open");
    await pass(SEARCH_SETTLE_MS);
    const rows = await counted(app);
    expect(rows).toMatchObject([
      { text: "comedy", openedEventId: "telugu-standup" },
      { text: "comedy", openedEventId: "open-mic" },
      { text: "comedy open", openedEventId: null },
    ]);
    expect(rows[1]?.id).toBe(rows[0]?.id);
    expect(rows[2]?.id).not.toBe(rows[0]?.id);
    expect(searches()).toEqual([{ text: "comedy", results: 2, opened: true }]);
  });

  it("counts the same words again when the person changed them in between, however quickly", async () => {
    const app = await open(finds(CATALOGUE));
    await lookFor("comedy");
    await fireEvent.press(screen.getByTestId("event-card-open-mic"));
    await type("jazz");
    await pass(50);
    await type("comedy");
    await fireEvent(field(), "submitEditing");
    await pass(20);
    const rows = await counted(app);
    expect(rows).toMatchObject([
      { text: "comedy", openedEventId: "open-mic" },
      { text: "comedy", openedEventId: null },
    ]);
    expect(rows[1]?.id).not.toBe(rows[0]?.id);
    expect(searches()).toEqual([{ text: "comedy", results: 2, opened: true }]);
  });

  it("does not take an old press of Search for one of the same words typed again on the way to others", async () => {
    const app = await open(finds(CATALOGUE));
    await type("comedy");
    await fireEvent(field(), "submitEditing");
    await pass(20);
    await fireEvent.press(screen.getByTestId("event-card-open-mic"));
    await type("comed");
    await pass(20);
    await type("comedy");
    await pass(50);
    await type("jazz");
    await pass(50);
    const rows = await counted(app);
    expect(new Set(rows.map((row) => row.id)).size).toBe(1);
  });

  it("counts nothing that the person did not have in front of them", async () => {
    const app = await openHeld();
    await lookFor("jazz");
    // A notification opened something else over the search.
    await app.inFront(false);
    await app.release();
    await pass(SEARCH_SETTLE_MS);
    expect(await counted(app)).toEqual([]);
    await app.inFront(true);
    await pass(SEARCH_SETTLE_MS);
    expect(await counted(app)).toMatchObject([{ text: "jazz", results: 1 }]);

    const gone = await openHeld();
    await lookFor("yoga");
    await gone.inFront(false);
    await gone.release();
    await gone.leave();
    expect(await counted(gone)).toEqual([]);
  });

  it("starts another search after the field is cleared, even for the same words", async () => {
    const app = await open(finds(CATALOGUE));
    await lookFor("jazz");
    await pass(SEARCH_SETTLE_MS);
    await fireEvent.press(screen.getByTestId("search-clear"));
    expect(searches()).toEqual([{ text: "jazz", results: 1, opened: false }]);
    await lookFor("jazz");
    await pass(SEARCH_SETTLE_MS);
    const [first, second] = await counted(app);
    expect(second?.text).toBe("jazz");
    expect(second?.id).not.toBe(first?.id);
    await app.leave();
    expect(searches()).toHaveLength(2);
  });

  it("counts at once on Search, on leaving, and when the screen says we have noted it", async () => {
    const submitted = await open(finds(CATALOGUE));
    await type("comedy");
    await fireEvent(field(), "submitEditing");
    await pass(20);
    expect(await counted(submitted)).toMatchObject([{ text: "comedy", results: 2 }]);
    await submitted.leave();

    const left = await open(finds(CATALOGUE));
    await lookFor("jazz");
    // A screen on its way out is not in front any more.
    await left.inFront(false);
    await left.leave();
    expect(await counted(left)).toMatchObject([{ text: "jazz", results: 1, openedEventId: null }]);

    const nothing = await open();
    await lookFor("falconry");
    expect(screen.getByText(search.empty.body)).toBeOnTheScreen();
    expect(await counted(nothing)).toMatchObject([{ text: "falconry", results: 0 }]);
  });

  it("says and counts every match when there are more than the server sends", async () => {
    const app = await open(finds({ workshop: json(200, { ...eventPage(EVENTS), match: "exact", total: 56 }) }));
    await lookFor("workshop");
    expect(screen.getByText(search.best(EVENTS.length, 56))).toBeOnTheScreen();
    await pass(SEARCH_SETTLE_MS);
    expect(await counted(app)).toMatchObject([{ text: "workshop", results: 56 }]);
  });

  it("counts near misses as nothing found", async () => {
    const app = await open(finds({ comdy: answer(EVENTS.slice(2, 3), "closest") }));
    await lookFor("comdy");
    await pass(SEARCH_SETTLE_MS);
    expect(await counted(app)).toMatchObject([{ text: "comdy", results: 0 }]);
  });

  it("counts nothing for a text that got no answer", async () => {
    const app = await open(json(400, { error: "bad" }));
    await lookFor("comedy");
    await pass(SEARCH_SETTLE_MS);
    await app.leave();
    expect(await counted(app)).toEqual([]);
    expect(searches()).toEqual([]);
  });
});

it("writes what was typed to no store on the phone", async () => {
  const app = await open(finds(CATALOGUE));
  const writes = [jest.spyOn(app.prefs, "set"), jest.spyOn(app.cacheStore, "set"), jest.spyOn(app.secure, "set")];
  await lookFor("comedy");
  await pass(5_000);
  expect(app.cacheStore.set).toHaveBeenCalled();
  expect(JSON.stringify(writes.flatMap((spy) => spy.mock.calls))).not.toMatch(/comedy"|telugu-standup/);
});
