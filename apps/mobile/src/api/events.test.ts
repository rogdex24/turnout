import { focusManager, InfiniteQueryObserver, onlineManager } from "@tanstack/react-query";
import { ApiError } from "../model/apiError";
import { createApiClient } from "./client";
import { createConnectivity } from "./connectivity";
import { areasBody, EVENTS, eventDetailFixture, eventPage } from "./eventFixtures";
import { areasQuery, eventDetailQuery, eventsListQuery, refreshEventsList, searchQuery } from "./events";
import { keyStartsWith, queryKeys } from "./keys";
import { clearTestClients, json, routedTransport, testQueryClient } from "./testing";

afterEach(() => clearTestClients());

function setup(routes: Parameters<typeof routedTransport>[0]) {
  const net = routedTransport(routes);
  const api = createApiClient({
    origin: "http://test.local",
    // The catalogue is public. A call that asked for a token would throw here.
    session: {
      accessToken: async () => {
        throw new Error("the catalogue must not send a token");
      },
      refreshAfterUnauthorised: async () => null,
      signOut: async () => undefined,
      endings: () => 0,
    },
    connectivity: createConnectivity(),
    transport: net.transport,
  });
  return { net, api, queryClient: testQueryClient() };
}

describe("refreshEventsList", () => {
  // M9: a pull to refresh read again every page the person had scrolled through, one request after another.
  it("reads the first page again and drops the rest", async () => {
    const { net, api, queryClient } = setup({
      "GET /api/events": [
        json(200, eventPage(EVENTS.slice(0, 1), "c1")),
        json(200, eventPage(EVENTS.slice(1, 2), "c2")),
        json(200, eventPage(EVENTS.slice(2, 3), "c3")),
        json(200, eventPage(EVENTS.slice(0, 2), "c1")),
      ],
    });
    const observer = new InfiniteQueryObserver(queryClient, eventsListQuery(api, {}));
    const stop = observer.subscribe(() => {});
    await observer.refetch();
    await observer.fetchNextPage();
    await observer.fetchNextPage();
    expect(net.calls).toHaveLength(3);
    await refreshEventsList(queryClient, {});
    expect(net.calls).toHaveLength(4);
    expect(new URL(net.calls[3]?.url ?? "").searchParams.has("cursor")).toBe(false);
    expect(queryClient.getQueryData<{ pages: unknown[] }>(queryKeys.eventsList({}))?.pages).toHaveLength(1);
    stop();
  });
});

describe("eventsListQuery", () => {
  it("sends each filter it is given and no group_eligible", async () => {
    const { net, api, queryClient } = setup({ "GET /api/events": json(200, eventPage(EVENTS.slice(0, 2))) });
    await queryClient.fetchInfiniteQuery(
      eventsListQuery(api, { area: "hitec-city", from: "2026-10-31", skill: "beginner", organiser: "o1" }),
    );
    const url = new URL(net.calls[0]?.url ?? "");
    expect(url.pathname).toBe("/api/events");
    expect(url.searchParams.get("from")).toBe("2026-10-31");
    expect(url.searchParams.get("skill")).toBe("beginner");
    expect(url.searchParams.get("organiser")).toBe("o1");
    expect(url.searchParams.has("group_eligible")).toBe(false);
    expect(url.searchParams.get("area")).toBe("hitec-city");
    expect(url.searchParams.has("cursor")).toBe(false);
    expect(net.calls[0]?.headers.authorization).toBeUndefined();
  });

  it("leaves the area out for every area and follows the cursor to the next page", async () => {
    const { net, api, queryClient } = setup({
      "GET /api/events": [json(200, eventPage(EVENTS.slice(0, 2), "c2")), json(200, eventPage(EVENTS.slice(2), null))],
    });
    const options = eventsListQuery(api, {});
    const observer = new InfiniteQueryObserver(queryClient, options);
    const first = await observer.refetch();
    expect(first.data?.pages).toHaveLength(1);
    expect(observer.getCurrentResult().hasNextPage).toBe(true);
    const both = await observer.fetchNextPage();
    expect(both.data?.pages.map((p) => p.events.length)).toEqual([2, 3]);
    expect(observer.getCurrentResult().hasNextPage).toBe(false);
    expect(new URL(net.calls[0]?.url ?? "").searchParams.has("area")).toBe(false);
    expect(new URL(net.calls[1]?.url ?? "").searchParams.get("cursor")).toBe("c2");
  });

  it("is kept under the events list key, which is the one written to disk", () => {
    const { api } = setup({});
    expect(keyStartsWith(eventsListQuery(api, { area: "x" }).queryKey, ["events", "list"])).toBe(true);
    expect(eventsListQuery(api, { area: "x" }).queryKey).toEqual(queryKeys.eventsList({ area: "x" }));
  });

  it("fails as a server error when the answer is not an event list", async () => {
    const { api, queryClient } = setup({ "GET /api/events": json(200, { events: "nope" }) });
    queryClient.setQueryDefaults(queryKeys.eventsList({}), { retry: false });
    await expect(queryClient.fetchInfiniteQuery(eventsListQuery(api, {}))).rejects.toMatchObject({ kind: "server", code: "bad_response" });
  });
});

describe("searchQuery", () => {
  it("asks for the text alone, without a token, and says which text the answer is for", async () => {
    const { net, api, queryClient } = setup({ "GET /api/events": json(200, { ...eventPage(EVENTS.slice(0, 2)), match: "exact" }) });
    const answer = await queryClient.fetchQuery(searchQuery(api, "jazz & blues"));
    expect(answer).toEqual({ text: "jazz & blues", events: EVENTS.slice(0, 2), total: 2, closest: false });
    expect(Object.fromEntries(new URL(net.calls[0]?.url ?? "").searchParams)).toEqual({ q: "jazz & blues" });
    expect(net.calls[0]?.headers.authorization).toBeUndefined();
  });

  it("says when these are only near misses", async () => {
    const { api, queryClient } = setup({ "GET /api/events": json(200, { ...eventPage(EVENTS.slice(0, 1)), match: "closest" }) });
    expect(await queryClient.fetchQuery(searchQuery(api, "badmintn"))).toMatchObject({ closest: true });
  });
});

describe("a list around a place", () => {
  const near = { lat: 17.44, lng: 78.35 };

  it("asks before each request whether the place may still be read, the next page and a retry too", async () => {
    const { net, api, queryClient } = setup({
      "GET /api/events": [json(200, eventPage(EVENTS, "c1")), json(500, {}), json(200, eventPage(EVENTS))],
    });
    let allowed = true;
    const query = { ...eventsListQuery(api, near, async () => allowed), retry: 1, retryDelay: 1 };
    const observer = new InfiniteQueryObserver(queryClient, query);
    const stop = observer.subscribe(() => undefined);
    await observer.refetch({ cancelRefetch: false });
    expect(net.calls).toHaveLength(1);
    allowed = false;
    expect((await observer.fetchNextPage()).isError).toBe(true);
    await observer.refetch();
    expect(net.calls).toHaveLength(1);
    stop();
  });

  it("asks for nothing once the list was left while the permission was read", async () => {
    const { net, api, queryClient } = setup({ "GET /api/events": json(200, eventPage(EVENTS)) });
    let answer: (may: boolean) => void = () => undefined;
    const query = eventsListQuery(api, near, () => new Promise((resolve) => (answer = resolve)));
    const leave = new InfiniteQueryObserver(queryClient, query).subscribe(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 5));
    leave();
    answer(true);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(net.calls).toHaveLength(0);
  });

  it("asks for nothing when nobody says the place may be read", async () => {
    const { net, api, queryClient } = setup({ "GET /api/events": json(200, eventPage(EVENTS)) });
    await expect(queryClient.fetchInfiniteQuery(eventsListQuery(api, near))).rejects.toThrow();
    expect(net.calls).toHaveLength(0);
  });
});

describe("a list that has gone old", () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    focusManager.setFocused(undefined);
  });

  it.each([
    ["an area", { area: "gachibowli" }, 1],
    // The phone may no longer allow the place, and only Home finds that out first.
    ["a place", { lat: 17.44, lng: 78.35 }, 0],
  ])("around %s", async (_name, filters, reads) => {
    const { net, api, queryClient } = setup({ "GET /api/events": json(200, eventPage(EVENTS)) });
    const query = eventsListQuery(api, filters, async () => true);
    queryClient.mount();
    const old = () => queryClient.setQueryData(query.queryKey, { pages: [eventPage(EVENTS)], pageParams: [null] }, { updatedAt: 1 });
    old();
    const stop = new InfiniteQueryObserver(queryClient, { ...query, staleTime: 1000, refetchOnMount: false }).subscribe(() => undefined);
    const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await settle();
    expect(net.calls).toHaveLength(reads);
    old();
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await settle();
    expect(net.calls).toHaveLength(reads * 2);
    stop();
    queryClient.unmount();
  });
});

describe("areasQuery", () => {
  it("reads the areas from the catalogue tools path, outside the app API", async () => {
    const { net, api, queryClient } = setup({ "GET /tools/list_areas": json(200, areasBody()) });
    const data = await queryClient.fetchQuery(areasQuery(api));
    expect(data.areas.map((a) => a.slug)).toEqual(["hitec-city", "jubilee-hills", "banjara-hills", "gachibowli"]);
    expect(new URL(net.calls[0]?.url ?? "").pathname).toBe("/tools/list_areas");
  });
});

describe("eventDetailQuery", () => {
  it("reads one event by its id", async () => {
    const { net, api, queryClient } = setup({ "GET /api/events/monsoon-theory": json(200, eventDetailFixture()) });
    const event = await queryClient.fetchQuery(eventDetailQuery(api, "monsoon-theory"));
    expect(event.title).toBe("The Monsoon Theory");
    expect(new URL(net.calls[0]?.url ?? "").pathname).toBe("/api/events/monsoon-theory");
  });

  it("encodes an id that is not path-safe", async () => {
    const { net, api, queryClient } = setup({ "GET /api/events/a%2Fb": json(404, { error: "not_found" }) });
    queryClient.setQueryDefaults(queryKeys.eventDetail("a/b"), { retry: false });
    await expect(queryClient.fetchQuery(eventDetailQuery(api, "a/b"))).rejects.toBeInstanceOf(ApiError);
    expect(new URL(net.calls[0]?.url ?? "").pathname).toBe("/api/events/a%2Fb");
  });

  it("reads a missing event as not found", async () => {
    const { api, queryClient } = setup({ "GET /api/events/gone": json(404, { error: "not_found" }) });
    queryClient.setQueryDefaults(queryKeys.eventDetail("gone"), { retry: false });
    await expect(queryClient.fetchQuery(eventDetailQuery(api, "gone"))).rejects.toMatchObject({ kind: "not_found", status: 404 });
  });
});
