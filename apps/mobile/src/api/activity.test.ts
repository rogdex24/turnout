import { MutationObserver } from "@tanstack/react-query";
import type { FollowsResponse, SavedEventsResponse } from "@turnout/contract/app/activity";
import { followMutation, isFollowing, isSaved, recordClick, savedFromEvent, saveMutation, withFollow, withSave } from "./activity";
import { createApiClient } from "./client";
import { createConnectivity } from "./connectivity";
import { EVENTS, eventFixture } from "./eventFixtures";
import { goingAloneMutation } from "./goingAlone";
import { queryKeys } from "./keys";
import { clearTestClients, json, routedTransport, testQueryClient } from "./testing";

afterEach(() => clearTestClients());

function setup(routes: Parameters<typeof routedTransport>[0]) {
  const net = routedTransport(routes);
  const api = createApiClient({
    origin: "http://test.local",
    session: {
      accessToken: async () => "token",
      refreshAfterUnauthorised: async () => null,
      signOut: async () => undefined,
      endings: () => 0,
    },
    connectivity: createConnectivity(),
    transport: net.transport,
  });
  return { net, api, queryClient: testQueryClient() };
}

const [first, second, third] = EVENTS.map((event) => savedFromEvent(event, "2026-10-29T10:00:00.000Z"));
const saved = (...rows: (typeof first)[]): SavedEventsResponse => ({ saves: rows.filter((row) => row !== undefined) });

describe("withSave", () => {
  it("adds in start order and takes out by id", () => {
    if (!first || !second || !third) throw new Error("fixtures");
    expect(withSave(saved(first, third), { event: second, saved: true })?.saves.map((s) => s.eventId)).toEqual([
      first.eventId,
      second.eventId,
      third.eventId,
    ]);
    expect(withSave(saved(first, second), { event: first, saved: false })?.saves.map((s) => s.eventId)).toEqual([second.eventId]);
    const moved = { eventId: first.eventId, time: null, place: null, backOn: true };
    const list = { ...saved(first), gone: [{ ...second, status: "delisted" as const }], changes: [moved] };
    expect(withSave(list, { event: second, saved: false })).toEqual({ ...saved(first), gone: [], changes: [moved] });
    expect(withSave(undefined, { event: first, saved: true })).toBeUndefined();
  });
});

describe("withFollow", () => {
  it("puts a new follow first and takes one out by kind and id", () => {
    const old: FollowsResponse = { follows: [{ kind: "organiser", id: "a", name: "Host A", followedAt: "2026-10-01T00:00:00.000Z" }] };
    const follow = { kind: "organiser" as const, id: "b", name: "Host B", followedAt: "2026-10-02T00:00:00.000Z" };
    const added = withFollow(old, { follow, followed: true });
    expect(added?.follows.map((f) => f.id)).toEqual(["b", "a"]);
    expect(isFollowing(added, "organiser", "b")).toBe(true);
    expect(isFollowing(added, "series", "b")).toBe(false);
    expect(withFollow(added, { follow, followed: false })?.follows.map((f) => f.id)).toEqual(["a"]);
  });
});

describe("saveMutation", () => {
  it("shows the save at once and keeps it when the server agrees", async () => {
    if (!first) throw new Error("fixtures");
    const { net, api, queryClient } = setup({
      [`PUT /events/${first.eventId}/save`]: { status: 204, text: "", retryAfter: null },
      "GET /saves": json(200, saved(first)),
    });
    queryClient.setQueryData(queryKeys.saves(), saved());
    const observer = new MutationObserver(queryClient, saveMutation(api, queryClient));
    const pending = observer.mutate({ event: first, saved: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(isSaved(queryClient.getQueryData(queryKeys.saves()), first.eventId)).toBe(true);
    await pending;
    expect(net.calls[0]?.method).toBe("PUT");
    expect(isSaved(queryClient.getQueryData(queryKeys.saves()), first.eventId)).toBe(true);
  });

  it("puts the list back when the server says no", async () => {
    if (!first) throw new Error("fixtures");
    const { api, queryClient } = setup({ [`DELETE /events/${first.eventId}/save`]: json(500, { error: "internal" }) });
    queryClient.setQueryData(queryKeys.saves(), saved(first));
    queryClient.setQueryDefaults(queryKeys.saves(), { enabled: false });
    const observer = new MutationObserver(queryClient, { ...saveMutation(api, queryClient), retry: false });
    await expect(observer.mutate({ event: first, saved: false })).rejects.toBeTruthy();
    expect(isSaved(queryClient.getQueryData(queryKeys.saves()), first.eventId)).toBe(true);
  });
});

describe("followMutation", () => {
  it("follows an organiser on its path", async () => {
    const { net, api, queryClient } = setup({
      "PUT /organisers/o1/follow": { status: 204, text: "", retryAfter: null },
      "GET /follows": json(200, { follows: [] }),
    });
    const observer = new MutationObserver(queryClient, followMutation(api, queryClient));
    await observer.mutate({
      follow: { kind: "organiser", id: "o1", name: "Host One", followedAt: "2026-10-02T00:00:00.000Z" },
      followed: true,
    });
    expect(new URL(net.calls[0]?.url ?? "").pathname).toBe("/api/app/v1/organisers/o1/follow");
  });
});

describe("a change still under way when the person signs out", () => {
  type Undone = { key: readonly unknown[]; theirs: unknown; routes: string; begin: (parts: ReturnType<typeof setup>) => Promise<unknown> };
  const event = savedFromEvent(eventFixture({ id: "e1" }), "2026-10-29T10:00:00.000Z");
  const follow = { kind: "organiser" as const, id: "o1", name: "Host One", followedAt: "2026-10-02T00:00:00.000Z" };
  const cases: [string, Undone][] = [
    [
      "a save",
      {
        key: queryKeys.saves(),
        theirs: { saves: [event] },
        routes: "DELETE /events/e1/save",
        begin: ({ api, queryClient }) => new MutationObserver(queryClient, saveMutation(api, queryClient)).mutate({ event, saved: false }),
      },
    ],
    [
      "a follow",
      {
        key: queryKeys.follows(),
        theirs: { follows: [follow] },
        routes: "DELETE /organisers/o1/follow",
        begin: ({ api, queryClient }) =>
          new MutationObserver(queryClient, followMutation(api, queryClient)).mutate({ follow, followed: false }),
      },
    ],
    [
      "a going-alone mark",
      {
        key: queryKeys.goingAlone("e1"),
        theirs: { goingAlone: { mine: true, tellHost: true } },
        routes: "DELETE /events/e1/going-alone",
        begin: ({ api, queryClient }) =>
          new MutationObserver(queryClient, goingAloneMutation(api, queryClient, "e1")).mutate({ going: false, tellHost: false }),
      },
    ],
  ];
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it.each(cases)("%s that fails does not put their list in the next person's cache", async (_name, { key, theirs, routes, begin }) => {
    let fail: () => void = () => undefined;
    const app = setup({
      [routes]: () =>
        new Promise((resolve) => {
          fail = () => resolve(json(500, { error: "internal" }));
        }),
    });
    app.queryClient.setQueryData(key, theirs);
    const changing = begin(app);
    await settle();
    app.queryClient.clear();
    fail();
    await expect(changing).rejects.toMatchObject({ kind: "server" });
    expect(app.queryClient.getQueryData(key)).toBeUndefined();

    // Nor over the list the next person has by then.
    app.queryClient.setQueryData(key, theirs);
    const again = begin(app);
    await settle();
    app.queryClient.clear();
    const next = { mine: "next" };
    app.queryClient.setQueryData(key, next);
    fail();
    await expect(again).rejects.toMatchObject({ kind: "server" });
    expect(app.queryClient.getQueryData(key)).toEqual(next);
  });

  it.each(cases)("%s begun just before writes nothing into the next person's cache", async (_name, { key, theirs, routes, begin }) => {
    const app = setup({ [routes]: json(500, { error: "internal" }) });
    app.queryClient.setQueryData(key, theirs);
    const changing = begin(app);
    app.queryClient.clear();
    app.queryClient.setQueryData(key, theirs);
    const seen = new Set<unknown>();
    app.queryClient.getQueryCache().subscribe(({ query }) => seen.add(query.state.data));
    await expect(changing).rejects.toMatchObject({ kind: "server" });
    seen.delete(theirs);
    expect([...seen]).toEqual([]);
  });
});

describe("recordClick", () => {
  it("posts the click and swallows a failure", async () => {
    const { net, api } = setup({ "POST /events/e1/click": json(500, { error: "internal" }) });
    recordClick(api, "e1");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(net.calls[0]?.method).toBe("POST");
  });
});
