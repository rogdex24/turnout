import { dehydrate, MutationObserver, type QueryClient } from "@tanstack/react-query";
import type { PersistedClient } from "@tanstack/react-query-persist-client";
import { ApiError } from "../model/apiError";
import { eventDetailFixture } from "./eventFixtures";
import { queryKeys } from "./keys";
import { CACHE_STORE_KEY, cacheBuster, createCachePersister, dehydrateOptions, trimForDisk } from "./persister";
import { memoryKv } from "./prefs";
import { clearTestClients, testQueryClient } from "./testing";

afterEach(() => clearTestClients());

function snapshot(client: QueryClient): PersistedClient {
  return { timestamp: 1, buster: "1.0.0:u1", clientState: dehydrate(client, dehydrateOptions) };
}

describe("dehydrate allowlist", () => {
  it("keeps the allowlisted queries and drops the rest", () => {
    const client = testQueryClient();
    client.setQueryData(queryKeys.me(), { id: "u1" });
    client.setQueryData(queryKeys.follows(), ["Bandra"]);
    client.setQueryData(queryKeys.organiser("abc"), { name: "x" });
    client.setQueryData(["after", "g1"], { answers: "a private answer" });
    client.setQueryData(["thread", "g1"], { messages: [] });
    const keys = snapshot(client).clientState.queries.map((query) => query.queryKey[0]);
    expect(keys.sort()).toEqual(["follows", "me"]);
  });

  // M3: a failed refresh left the query in error with its last data, and the next write dropped the meet card and the chat.
  it("keeps the last good data of a query whose refresh failed, written as that good answer", async () => {
    const client = testQueryClient();
    client.setQueryData(queryKeys.me(), { id: "u1" });
    await client
      .fetchQuery({ queryKey: queryKeys.me(), queryFn: () => Promise.reject(new Error("no")), retry: false, staleTime: 0 })
      .catch(() => {});
    expect(client.getQueryState(queryKeys.me())?.status).toBe("error");
    const [kept] = trimForDisk(snapshot(client)).clientState.queries;
    expect(kept?.state).toMatchObject({ status: "success", error: null, data: { id: "u1" } });
  });

  it("does not keep a query that failed with nothing to show", async () => {
    const client = testQueryClient();
    await client.prefetchQuery({ queryKey: queryKeys.config(), queryFn: () => Promise.reject(new Error("no")), retry: false });
    expect(snapshot(client).clientState.queries).toHaveLength(0);
  });
});

describe("events list on disk", () => {
  it("keeps the first page only", () => {
    const client = testQueryClient();
    client.setQueryData(queryKeys.eventsList({ area: "Bandra" }), {
      pages: [{ items: [1] }, { items: [2] }, { items: [3] }],
      pageParams: [null, "c1", "c2"],
    });
    const trimmed = trimForDisk(snapshot(client));
    const [query] = trimmed.clientState.queries;
    expect(query?.state.data).toEqual({ pages: [{ items: [1] }], pageParams: [null] });
  });

  it("leaves other queries alone", () => {
    const client = testQueryClient();
    client.setQueryData(queryKeys.follows(), ["a", "b"]);
    const trimmed = trimForDisk(snapshot(client));
    expect(trimmed.clientState.queries[0]?.state.data).toEqual(["a", "b"]);
  });
});

describe("event pages on disk", () => {
  const NOW = Date.parse("2026-10-30T20:00:00+05:30");
  const page = (client: QueryClient, id: string, starts_at_local: string) =>
    client.setQueryData(queryKeys.eventDetail(id), eventDetailFixture({ id, starts_at_local }));
  const kept = (client: QueryClient) => trimForDisk(snapshot(client), NOW).clientState.queries.map((query) => query.queryKey[2]);

  it("keeps tonight's page and last night's, and drops the ones that are over", () => {
    const client = testQueryClient();
    page(client, "long-over", "2026-10-28T20:00:00+05:30");
    page(client, "last-night", "2026-10-29T23:30:00+05:30");
    page(client, "tonight", "2026-10-30T20:00:00+05:30");
    page(client, "a-day-with-no-time", "2026-11-02");
    client.setQueryData(queryKeys.follows(), []);
    expect(kept(client)).toEqual(["last-night", "tonight", "a-day-with-no-time", undefined]);
  });

  it("keeps an event of several days until it is over", () => {
    const client = testQueryClient();
    const days = (id: string, ends_at: string) =>
      client.setQueryData(queryKeys.eventDetail(id), eventDetailFixture({ id, starts_at_local: "2026-10-27T10:00:00+05:30", ends_at }));
    days("still-on", "2026-10-31T14:00:00.000Z");
    days("over", "2026-10-28T14:00:00.000Z");
    expect(kept(client)).toEqual(["still-on"]);
  });

  it("drops a page the server has since said is gone", async () => {
    const client = testQueryClient();
    page(client, "tonight", "2026-10-30T20:00:00+05:30");
    const queryKey = queryKeys.eventDetail("tonight");
    const gone = () => Promise.reject(new ApiError("not_found", 404, "not_found"));
    await client.fetchQuery({ queryKey, queryFn: gone, retry: false, staleTime: 0 }).catch(() => {});
    expect(kept(client)).toEqual([]);
  });

  it("keeps the soonest when many were opened", () => {
    const client = testQueryClient();
    for (let n = 0; n < 60; n += 1) page(client, `later-${n}`, "2026-12-01T20:00:00+05:30");
    page(client, "tonight", "2026-10-30T20:00:00+05:30");
    expect(kept(client)).toHaveLength(50);
    expect(kept(client)).toContain("tonight");
  });
});

describe("cache persister", () => {
  afterEach(() => jest.useRealTimers());

  it("writes after the throttle and reads it back", () => {
    jest.useFakeTimers();
    const store = memoryKv();
    const persister = createCachePersister(store, { throttleMs: 1000 });
    const client = testQueryClient();
    client.setQueryData(queryKeys.follows(), ["Bandra"]);
    void persister.persistClient(snapshot(client));
    expect(store.getString(CACHE_STORE_KEY)).toBeUndefined();
    jest.advanceTimersByTime(1000);
    const restored = persister.restoreClient() as PersistedClient;
    expect(restored.buster).toBe("1.0.0:u1");
    expect(restored.clientState.queries[0]?.queryKey).toEqual(["follows"]);
  });

  it("stamps each write with the buster of the moment, so a sign-in during the run is kept", () => {
    jest.useFakeTimers();
    const store = memoryKv();
    let buster = cacheBuster("1.0.0", null);
    const persister = createCachePersister(store, { throttleMs: 1000, buster: () => buster });
    const client = testQueryClient();
    client.setQueryData(queryKeys.follows(), ["Bandra"]);
    buster = cacheBuster("1.0.0", "u2");
    void persister.persistClient(snapshot(client));
    jest.advanceTimersByTime(1000);
    expect((persister.restoreClient() as PersistedClient).buster).toBe("1.0.0:u2");
  });

  it("writes the last state only", () => {
    jest.useFakeTimers();
    const store = memoryKv();
    const persister = createCachePersister(store, { throttleMs: 1000 });
    const client = testQueryClient();
    client.setQueryData(queryKeys.follows(), ["first"]);
    void persister.persistClient(snapshot(client));
    client.setQueryData(queryKeys.follows(), ["second"]);
    void persister.persistClient(snapshot(client));
    jest.advanceTimersByTime(1000);
    expect(store.getString(CACHE_STORE_KEY)).toContain("second");
    expect(store.getString(CACHE_STORE_KEY)).not.toContain("first");
  });

  it("removes the cache and cancels a pending write on sign-out", () => {
    jest.useFakeTimers();
    const store = memoryKv();
    const persister = createCachePersister(store, { throttleMs: 1000 });
    void persister.persistClient(snapshot(testQueryClient()));
    void persister.removeClient();
    jest.advanceTimersByTime(5000);
    expect(store.getString(CACHE_STORE_KEY)).toBeUndefined();
  });

  it("writes nothing while no one is signed in, so a late write does not put the last person back on disk", () => {
    jest.useFakeTimers();
    const store = memoryKv();
    let signedIn = true;
    const persister = createCachePersister(store, { throttleMs: 1000, signedIn: () => signedIn });
    const client = testQueryClient();
    client.setQueryData(queryKeys.follows(), ["Bandra"]);
    void persister.persistClient(snapshot(client));
    signedIn = false;
    jest.advanceTimersByTime(1000);
    expect(store.getString(CACHE_STORE_KEY)).toBeUndefined();
    signedIn = true;
    void persister.persistClient(snapshot(client));
    jest.advanceTimersByTime(1000);
    expect(store.getString(CACHE_STORE_KEY)).toContain("Bandra");
  });

  it("drops a cache it cannot read", () => {
    const store = memoryKv();
    store.set(CACHE_STORE_KEY, "{not json");
    expect(createCachePersister(store).restoreClient()).toBeUndefined();
    expect(store.getString(CACHE_STORE_KEY)).toBeUndefined();
  });
});

describe("buster", () => {
  it("changes with the app version and with the person", () => {
    expect(cacheBuster("1.0.0", "u1")).not.toBe(cacheBuster("1.0.1", "u1"));
    expect(cacheBuster("1.0.0", "u1")).not.toBe(cacheBuster("1.0.0", "u2"));
    expect(cacheBuster("1.0.0", null)).toBe("1.0.0:none");
  });
});

describe("queued mutations", () => {
  it("writes no mutation to disk, paused or not", () => {
    const client = testQueryClient();
    const make = (name: string) =>
      new MutationObserver<unknown, Error, unknown>(client, {
        mutationKey: [name],
        mutationFn: () => new Promise(() => {}),
        networkMode: "online",
      });
    const offlineFlag = jest.spyOn(require("@tanstack/react-query").onlineManager, "isOnline").mockReturnValue(false);
    void make("checkin").mutate({ clientId: "c1", payload: {} });
    void make("something-else").mutate({ clientId: "c2", payload: {} });
    const names = snapshot(client).clientState.mutations.map((mutation) => mutation.mutationKey?.[0]);
    offlineFlag.mockRestore();
    expect(names).toEqual([]);
  });
});
