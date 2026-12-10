import type { MeResponse } from "@turnout/contract/app/me";
import { meFixture } from "../providers/testing";
import type { ApiClient } from "./client";
import { createConnectivity } from "./connectivity";
import { queryKeys } from "./keys";
import { HANDLE_POLL_MS, ME_START_DEADLINE_MS, meQuery, meRefetchInterval } from "./me";
import { clearTestClients, testQueryClient } from "./testing";

const query = (data: MeResponse | undefined) => ({ state: { data } }) as Parameters<typeof meRefetchInterval>[0];

describe("meRefetchInterval", () => {
  it("polls every minute while the handle check is pending", () => {
    expect(meRefetchInterval(query(meFixture({ handle: { state: "pending" } })))).toBe(HANDLE_POLL_MS);
    expect(HANDLE_POLL_MS).toBe(60_000);
  });

  it("stops once the handle is approved, rejected or missing, or before me has loaded", () => {
    for (const state of ["approved", "rejected", "missing"] as const) {
      expect(meRefetchInterval(query(meFixture({ handle: { state } })))).toBe(false);
    }
    expect(meRefetchInterval(query(undefined))).toBe(false);
  });
});

describe("the first me with nothing saved", () => {
  afterEach(() => {
    jest.useRealTimers();
    clearTestClients();
  });

  // M4: a blackholed refresh held the splash through three 20-second attempts and their backoff.
  it("gives up as offline after the start deadline, so the retry screen shows", async () => {
    jest.useFakeTimers();
    const connectivity = createConnectivity();
    const api: ApiClient = { request: () => new Promise(() => {}) };
    const client = testQueryClient();
    const result = client.fetchQuery({ ...meQuery(api, connectivity), retry: false }).catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(ME_START_DEADLINE_MS);
    expect(await result).toMatchObject({ kind: "offline" });
    expect(connectivity.isOffline()).toBe(true);
  });

  it("waits for the server as long as it takes once a me is saved", async () => {
    jest.useFakeTimers();
    let answer: (me: unknown) => void = () => {};
    const api: ApiClient = {
      request: <T>() =>
        new Promise<T>((resolve) => {
          answer = (me) => resolve(me as T);
        }),
    };
    const client = testQueryClient();
    client.setQueryData(queryKeys.me(), meFixture());
    const result = client.fetchQuery({ ...meQuery(api, createConnectivity()), staleTime: 0, retry: false });
    await jest.advanceTimersByTimeAsync(ME_START_DEADLINE_MS * 2);
    answer(meFixture({ handle: { state: "approved" } }));
    expect((await result).handle.state).toBe("approved");
  });
});
