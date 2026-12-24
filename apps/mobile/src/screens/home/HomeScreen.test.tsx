import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { MeResponse } from "@turnout/contract/app/me";
import { areasBody, EVENTS, eventPage } from "@/api/eventFixtures";
import { queryKeys } from "@/api/keys";
import { clearTestClients, json, type RouteReply } from "@/api/testing";
import { common } from "@/copy/common";
import { home } from "@/copy/home";
import { AppProviders } from "@/providers/AppProviders";
import { createTestApp, meFixture } from "@/providers/testing";
import { moments } from "@/ui/moments";
import { HomeScreen } from "./HomeScreen";

// FlashList marks itself loaded from a timer after the first layout. Let that timer run inside act so the update is not stray.
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

afterEach(async () => {
  await settle();
  clearTestClients();
  onlineManager.setOnline(true);
});

async function open(routes: Record<string, RouteReply | RouteReply[]> = {}, me: MeResponse = meFixture({ handle: { state: "approved" } })) {
  const onOpenEvent = jest.fn();
  const app = await createTestApp({
    me,
    welcomeSeen: true,
    routes: {
      "GET /api/events": json(200, eventPage(EVENTS)),
      "GET /tools/list_areas": json(200, areasBody()),
      ...routes,
    },
  });
  app.queryClient.setQueryData(queryKeys.me(), me);
  await render(
    <AppProviders deps={app.deps}>
      <HomeScreen onOpenEvent={onOpenEvent} />
    </AppProviders>,
  );
  await settle();
  return { ...app, onOpenEvent };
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
  let node = screen.getByTestId("window-toggle").parent;
  while (node && !node.props.refreshControl) node = node.parent;
  return node?.props.refreshControl.props;
}

const retryButton = () => screen.getByRole("button", { name: common.retry });

const eventCalls = (app: { transport: { callsTo: (key: string) => { url: string }[] } }) =>
  app.transport.callsTo("GET /api/events").map((call) => new URL(call.url).searchParams);

describe("HomeScreen", () => {
  it("shows the skeleton while the list loads, then the events by day", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await open({
      "GET /api/events": async () => {
        await held;
        return json(200, eventPage(EVENTS));
      },
    });
    expect(screen.getByTestId("home-loading")).toBeOnTheScreen();
    await act(async () => release());
    expect(await screen.findByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
    expect(screen.queryByTestId("home-loading")).toBeNull();
    expect(screen.getByRole("header", { name: home.title })).toBeOnTheScreen();
    expect(screen.getByTestId("event-card-biryani-wars")).toBeOnTheScreen();
  });

  it("asks the catalogue for every listed event and sends no token", async () => {
    const app = await open();
    await screen.findByTestId("event-card-monsoon-theory");
    const [params] = eventCalls(app);
    expect(params?.has("group_eligible")).toBe(false);
    const call = app.transport.callsTo("GET /api/events")[0] as unknown as { headers: Record<string, string> };
    expect(call.headers.authorization).toBeUndefined();
  });

  it("never puts a count of people on a card", async () => {
    await open();
    const card = await screen.findByTestId("event-card-monsoon-theory");
    expect(card.props.accessibilityLabel).not.toMatch(/looking|going|interested|people/i);
  });

  it("lists the areas that have events and hides the empty ones", async () => {
    await open();
    expect(await screen.findByTestId("area-all")).toBeOnTheScreen();
    expect(screen.getByTestId("area-hitec-city")).toBeOnTheScreen();
    expect(screen.getByTestId("area-banjara-hills")).toBeOnTheScreen();
    expect(screen.queryByTestId("area-gachibowli")).toBeNull();
  });

  it("picking an area asks for that area, and All areas goes back", async () => {
    const app = await open();
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    await waitFor(() => expect(eventCalls(app).some((p) => p.get("area") === "banjara-hills")).toBe(true));
    await fireEvent.press(screen.getByTestId("area-all"));
    await waitFor(() => expect(eventCalls(app).filter((p) => !p.has("area")).length).toBeGreaterThan(0));
  });

  it("keeps the list up while a new area loads, so the screen does not reset", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await open({
      "GET /api/events": [
        json(200, eventPage(EVENTS)),
        async () => {
          await held;
          return json(200, eventPage(EVENTS));
        },
      ],
    });
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    expect(screen.queryByTestId("home-loading")).toBeNull();
    expect(screen.getByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
    await act(async () => release());
  });

  it("shows the new filter's own error once its first try fails, never the old filter's events", async () => {
    await open({ "GET /api/events": [json(200, eventPage(EVENTS)), json(500, { error: "down" })] });
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    expect(await screen.findByText(common.errorServer)).toBeOnTheScreen();
    expect(screen.queryByTestId("event-card-monsoon-theory")).toBeNull();
  });

  it("says offline for a new filter that waits for the network, and Try again asks the server", async () => {
    const app = await open({ "GET /api/events": [json(200, eventPage(EVENTS)), new Error("no network")] });
    await screen.findByTestId("event-card-monsoon-theory");
    await act(async () => onlineManager.setOnline(false));
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    expect(await screen.findByText(common.errorOffline)).toBeOnTheScreen();
    expect(screen.queryByTestId("event-card-monsoon-theory")).toBeNull();
    app.transport.set("GET /api/events", json(200, eventPage(EVENTS)));
    // The button is busy until the automatic retry gives up on the network.
    await waitFor(() => expect(retryButton().props.accessibilityState).toMatchObject({ busy: false }), { timeout: 3000 });
    await fireEvent.press(retryButton());
    expect(await screen.findByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
    await act(async () => app.deps.connectivity.report(true));
  });

  it("keeps the error up with its button busy while Try again waits, and not the old filter's events", async () => {
    const second = heldReply(json(200, eventPage(EVENTS.slice(0, 1))));
    await open({ "GET /api/events": [json(200, eventPage(EVENTS)), json(400, { error: "bad" }), second.reply] });
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    expect(await screen.findByText(common.errorGeneric)).toBeOnTheScreen();
    await fireEvent.press(retryButton());
    await waitFor(() => expect(retryButton().props.accessibilityState).toMatchObject({ busy: true }));
    expect(screen.queryByTestId("event-card-telugu-standup")).toBeNull();
    expect(screen.queryByTestId("home-loading")).toBeNull();
    await second.release();
    expect(await screen.findByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
    expect(screen.queryByText(common.errorGeneric)).toBeNull();
  });

  it("does not hold one filter's error over another filter's loading", async () => {
    const second = heldReply(json(200, eventPage(EVENTS)));
    await open({ "GET /api/events": [json(400, { error: "bad" }), second.reply] });
    expect(await screen.findByText(common.errorGeneric)).toBeOnTheScreen();
    await fireEvent.press(await screen.findByTestId("area-banjara-hills"));
    expect(screen.queryByText(common.errorGeneric)).toBeNull();
    expect(screen.getByTestId("home-loading")).toBeOnTheScreen();
    await second.release();
    expect(await screen.findByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
  });

  it("keeps the header mounted from loading to error to ready, so its rows of chips stay where they were scrolled", async () => {
    const first = heldReply(json(400, { error: "bad" }));
    await open({ "GET /api/events": [first.reply, json(200, eventPage(EVENTS))] });
    const chips = screen.getByTestId("tag-chips");
    await first.release();
    await fireEvent.press(await screen.findByText(common.retry));
    await screen.findByTestId("event-card-monsoon-theory");
    expect(screen.getByTestId("tag-chips")).toBe(chips);
  });

  it("spins only for a pull, and stops when the read fails", async () => {
    const pulled = heldReply(json(400, { error: "bad" }));
    const background = heldReply(json(200, eventPage(EVENTS)));
    const app = await open({ "GET /api/events": [json(200, eventPage(EVENTS)), background.reply, pulled.reply] });
    await screen.findByTestId("event-card-monsoon-theory");
    await act(async () => void app.queryClient.invalidateQueries({ queryKey: queryKeys.eventsList({}) }));
    expect(eventCalls(app)).toHaveLength(2);
    expect(pull().refreshing).toBe(false);
    await background.release();
    await act(async () => pull().onRefresh());
    expect(pull().refreshing).toBe(true);
    await pulled.release();
    await waitFor(() => expect(pull().refreshing).toBe(false));
    expect(screen.getByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
  });

  it("stops the spinner when the filter changes, and does not bring it back with the first filter", async () => {
    const pulled = heldReply(json(200, eventPage(EVENTS)));
    await open({ "GET /api/events": [json(200, eventPage(EVENTS)), pulled.reply] });
    await screen.findByTestId("event-card-monsoon-theory");
    await act(async () => pull().onRefresh());
    expect(pull().refreshing).toBe(true);
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    expect(pull().refreshing).toBe(false);
    await fireEvent.press(screen.getByTestId("area-all"));
    expect(pull().refreshing).toBe(false);
    await pulled.release();
  });

  it("stops the spinner offline, and the read that resumes later does not show it", async () => {
    const app = await open({ "GET /api/events": [json(200, eventPage(EVENTS)), new Error("no network")] });
    await screen.findByTestId("event-card-monsoon-theory");
    await act(async () => pull().onRefresh());
    await waitFor(() => expect(pull().refreshing).toBe(false), { timeout: 3000 });
    const resumed = heldReply(json(200, eventPage(EVENTS)));
    app.transport.set("GET /api/events", resumed.reply);
    const before = eventCalls(app).length;
    await act(async () => app.deps.connectivity.report(true));
    await waitFor(() => expect(eventCalls(app).length).toBeGreaterThan(before));
    expect(pull().refreshing).toBe(false);
    await resumed.release();
  });

  it("ticks when the area changes, not when the chosen one is pressed again", async () => {
    const tick = jest.spyOn(moments, "selection").mockImplementation(() => undefined);
    await open();
    await fireEvent.press(await screen.findByTestId("area-all"));
    expect(tick).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("area-banjara-hills"));
    expect(tick).toHaveBeenCalledTimes(1);
    tick.mockRestore();
  });

  it("opens an event with its id", async () => {
    const { onOpenEvent } = await open();
    await fireEvent.press(await screen.findByTestId("event-card-telugu-standup"));
    expect(onOpenEvent).toHaveBeenCalledWith("telugu-standup");
  });

  it("says so when there are no events, with no filter to clear", async () => {
    await open({ "GET /api/events": json(200, eventPage([])) });
    expect(await screen.findByText(home.empty.title)).toBeOnTheScreen();
    expect(screen.getByText(home.empty.body)).toBeOnTheScreen();
    expect(screen.queryByText(home.empty.clear)).toBeNull();
  });

  it("offers Clear filters when the filters match nothing, and clearing shows everything again", async () => {
    await open({ "GET /api/events": [json(200, eventPage(EVENTS)), json(200, eventPage([])), json(200, eventPage(EVENTS))] });
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("area-hitec-city"));
    expect(await screen.findByText(home.empty.narrowedBody)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(home.empty.clear));
    expect(await screen.findByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
    expect(screen.getByTestId("area-all").props.accessibilityState).toMatchObject({ selected: true });
  });

  it("asks for this weekend's IST dates when the weekend is picked, and offers upcoming when it is empty", async () => {
    const app = await open({ "GET /api/events": [json(200, eventPage(EVENTS)), json(200, eventPage([]))] });
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("window-weekend"));
    await waitFor(() => expect(eventCalls(app).some((p) => p.has("from") && p.has("to"))).toBe(true));
    const params = eventCalls(app).find((p) => p.has("from"));
    expect(params?.get("from")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await screen.findByText(home.empty.weekendBody)).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(home.empty.upcoming));
    expect(screen.getByTestId("window-upcoming").props.accessibilityState).toMatchObject({ selected: true });
  });

  it("sends each tag chip as its facet, one activity at a time", async () => {
    const app = await open();
    await screen.findByTestId("event-card-monsoon-theory");
    await fireEvent.press(screen.getByTestId("chip-solo"));
    await waitFor(() => expect(eventCalls(app).some((p) => p.get("audience") === "solo-friendly")).toBe(true));
    await fireEvent.press(screen.getByTestId("chip-beginner"));
    await waitFor(() =>
      expect(eventCalls(app).some((p) => p.get("skill") === "beginner" && p.get("audience") === "solo-friendly")).toBe(true),
    );
    await fireEvent.press(screen.getByTestId("chip-welcoming"));
    await waitFor(() => expect(eventCalls(app).at(-1)?.get("newcomer_friendly")).toBe("1"));
    await fireEvent.press(screen.getByTestId("chip-running"));
    await fireEvent.press(screen.getByTestId("chip-quiz"));
    await waitFor(() => expect(eventCalls(app).at(-1)?.get("activity")).toBe("quiz"));
    expect(screen.getByTestId("chip-running").props.accessibilityState).toMatchObject({ selected: false });
  });

  it("shows the host name and the newcomer badges on a card", async () => {
    await open();
    const card = await screen.findByTestId("event-card-monsoon-theory");
    expect(card.props.accessibilityLabel).toContain("Hosted by Monsoon Collective");
    expect(card.props.accessibilityLabel).toContain("Solo-friendly, Beginner-friendly");
  });

  it("shows a plain error with Try again, and the retry loads the list", async () => {
    const app = await open({ "GET /api/events": json(400, { error: "bad" }) });
    app.queryClient.setQueryDefaults(queryKeys.eventsList({}), { retry: false });
    await act(() => app.queryClient.invalidateQueries({ queryKey: queryKeys.eventsList({}) }));
    expect(await screen.findByText(common.errorGeneric)).toBeOnTheScreen();
    app.transport.set("GET /api/events", json(200, eventPage(EVENTS)));
    await fireEvent.press(screen.getByText(common.retry));
    expect(await screen.findByTestId("event-card-monsoon-theory")).toBeOnTheScreen();
  });

  it("follows the cursor when the list reaches its end", async () => {
    const app = await open({
      "GET /api/events": [json(200, eventPage(EVENTS.slice(0, 2), "c2")), json(200, eventPage(EVENTS.slice(2), null))],
    });
    await screen.findByTestId("event-card-monsoon-theory");
    await waitFor(() => expect(eventCalls(app).some((p) => p.get("cursor") === "c2")).toBe(true));
  });

  it("reads the offline bar from the connection", async () => {
    const app = await open();
    await screen.findByTestId("event-card-monsoon-theory");
    expect(screen.queryByText(common.offlineBar)).toBeNull();
    await act(async () => app.deps.connectivity.report(false));
    // The bar waits before it shows, so one failed request does not move the page.
    expect(await screen.findByText(common.offlineBar, {}, { timeout: 3000 })).toBeOnTheScreen();
    await act(async () => app.deps.connectivity.report(true));
  });
});
