import { InfiniteQueryObserver } from "@tanstack/react-query";
import { ApiError } from "../model/apiError";
import { createApiClient } from "./client";
import { createConnectivity } from "./connectivity";
import { EVENTS, eventDetailFixture, eventPage } from "./eventFixtures";
import { eventDetailQuery, eventsListQuery, homeEventsQuery, searchQuery } from "./events";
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

describe("homeEventsQuery", () => {
  it("reads every page of the year ahead, each event once and in order, without a token", async () => {
    jest.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-30T09:00:00+05:30"));
    const { net, api, queryClient } = setup({
      "GET /api/events": [json(200, eventPage(EVENTS.slice(0, 3), "c1")), json(200, eventPage(EVENTS.slice(2), null))],
    });
    expect(await queryClient.fetchQuery(homeEventsQuery(api))).toEqual(EVENTS);
    jest.mocked(Date.now).mockRestore();
    const asked = net.calls.map((call) => Object.fromEntries(new URL(call.url).searchParams));
    const dates = { from: "2026-10-30", to: "2027-10-30", limit: "1000" };
    expect(asked).toEqual([dates, { ...dates, cursor: "c1" }]);
    expect(net.calls[0]?.headers.authorization).toBeUndefined();
  });

  it("stops at a cursor that never ends, and shows no half list when a page fails", async () => {
    const endless = setup({ "GET /api/events": json(200, eventPage(EVENTS, "again")) });
    expect(await endless.queryClient.fetchQuery(homeEventsQuery(endless.api))).toHaveLength(EVENTS.length);
    expect(endless.net.calls).toHaveLength(10);
    const broken = setup({ "GET /api/events": [json(200, eventPage(EVENTS, "c1")), json(400, { error: "bad" })] });
    await expect(broken.queryClient.fetchQuery({ ...homeEventsQuery(broken.api), retry: false })).rejects.toBeInstanceOf(ApiError);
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

describe("eventDetailQuery", () => {
  it("reads one event by its id", async () => {
    const { net, api, queryClient } = setup({ "GET /api/events/monsoon-theory": json(200, eventDetailFixture()) });
    const event = await queryClient.fetchQuery(eventDetailQuery(api, "monsoon-theory"));
    expect(event.title).toBe("The Monsoon Theory");
    expect(new URL(net.calls[0]?.url ?? "").pathname).toBe("/api/events/monsoon-theory");
  });

  it("keeps a page opened by its slug under the event's id too, where Saved looks for it", async () => {
    const { api, queryClient } = setup({ "GET /api/events/the-monsoon-theory": json(200, eventDetailFixture()) });
    const event = await queryClient.fetchQuery(eventDetailQuery(api, "the-monsoon-theory"));
    expect(queryClient.getQueryData(queryKeys.eventDetail("monsoon-theory"))).toEqual(event);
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
