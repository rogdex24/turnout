import type { SearchLog, StatsRequest } from "@turnout/contract/app/stats";
import { statsRequestSchema } from "@turnout/contract/app/stats";
import type { RawResponse } from "./client";
import { createApiClient } from "./client";
import { createConnectivity } from "./connectivity";
import { createStats, KEEP_AT_MOST, SEND_AFTER_MS, SEND_AT } from "./stats";
import { json } from "./testing";

const OK: RawResponse = { status: 204, text: "", retryAfter: null };
const LOST = new TypeError("Network request failed");

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

/** The queue on the real client. `replies` are taken in turn, and the last one repeats. */
function harness(...replies: (RawResponse | Error)[]) {
  const batches: StatsRequest[] = [];
  const session = {
    accessToken: async () => "token",
    refreshAfterUnauthorised: async () => null,
    signOut: async () => undefined,
    endings: () => 0,
  };
  const api = createApiClient({
    origin: "http://test.local",
    session,
    connectivity: createConnectivity(),
    transport: async ({ method, url, body }) => {
      expect(`${method} ${url}`).toBe("POST http://test.local/api/app/v1/stats");
      // The server refuses the whole batch for one row that breaks the contract.
      batches.push(statsRequestSchema.parse(JSON.parse(body ?? "")));
      const reply = (replies.length > 1 ? replies.shift() : replies[0]) ?? OK;
      if (reply instanceof Error) throw reply;
      return reply;
    },
  });
  let signedIn = true;
  const stats = createStats({ api, signedIn: () => signedIn });
  const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);
  const view = (n: number) => stats.view("event", `ev-${n}`, "home");
  const sign = (on: boolean) => {
    signedIn = on;
  };
  return { stats, batches, wait, view, sign };
}

const search = (n: number, text: string, openedEventId: string | null = null): SearchLog => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  text,
  results: 2,
  openedEventId,
});
const ids = (batch: StatsRequest | undefined) => batch?.views.map((row) => row.id);

it("sends one batch, 5 seconds after its first row", async () => {
  const h = harness();
  h.stats.view("event", "ev-1", "reel");
  await h.wait(SEND_AFTER_MS - 1000);
  h.stats.view("host", "org-1", "event");
  h.stats.search(search(1, "trek"));
  expect(h.batches).toEqual([]);
  await h.wait(1000);
  expect(h.batches).toEqual([
    {
      id: expect.any(String),
      views: [
        { kind: "event", id: "ev-1", source: "reel" },
        { kind: "host", id: "org-1", source: "event" },
      ],
      searches: [search(1, "trek")],
    },
  ]);
  await h.wait(60_000);
  expect(h.batches).toHaveLength(1);
});

it("sends at once when 50 rows wait", async () => {
  const h = harness();
  for (let n = 1; n < SEND_AT; n += 1) h.view(n);
  await h.wait(0);
  expect(h.batches).toEqual([]);
  h.view(SEND_AT);
  await h.wait(0);
  expect(h.batches[0]?.views).toHaveLength(SEND_AT);
});

it.each([
  ["no network", LOST],
  ["a server error", json(503, { error: { code: "internal", message: "x" } })],
])("sends the same batch again on %s, before the next rows, so the server counts it once", async (_name, reply) => {
  const h = harness(reply, OK);
  h.view(1);
  h.stats.search(search(1, "tr"));
  await h.stats.flush();
  // Nothing tries again by itself: a phone with no network is not woken for this.
  await h.wait(60_000);
  expect(h.batches).toHaveLength(1);
  h.view(2);
  h.stats.search(search(1, "trek"));
  await h.wait(SEND_AFTER_MS);
  expect(h.batches).toHaveLength(3);
  expect(h.batches[1]).toEqual(h.batches[0]);
  expect(ids(h.batches[2])).toEqual(["ev-2"]);
  expect(h.batches[2]?.searches).toEqual([search(1, "trek")]);
  expect(h.batches[2]?.id).not.toBe(h.batches[0]?.id);
});

it("drops a batch that waits for another try when the person signs out", async () => {
  const h = harness(LOST, OK);
  h.view(1);
  await h.stats.flush();
  h.stats.clear();
  h.view(2);
  await h.stats.flush();
  expect(h.batches.map(ids)).toEqual([["ev-1"], ["ev-2"]]);
});

it("drops a batch the server refuses", async () => {
  const h = harness(json(400, { error: { code: "invalid", message: "x" } }), OK);
  h.view(1);
  await h.stats.flush();
  h.view(2);
  await h.stats.flush();
  expect(h.batches.map(ids)).toEqual([["ev-1"], ["ev-2"]]);
});

it("keeps the lost batch and the newest rows, 200 in all, while the server cannot be reached", async () => {
  const h = harness(LOST, OK);
  for (let n = 1; n <= SEND_AT; n += 1) h.view(n);
  // The first batch is on its way and is lost; these queue up behind it.
  for (let n = SEND_AT + 1; n <= 230; n += 1) h.view(n);
  await h.wait(0);
  h.batches.length = 0;
  await h.stats.flush();
  expect(h.batches.map((batch) => batch.views.length)).toEqual([SEND_AT, 100, 50]);
  expect(ids(h.batches[0])?.[0]).toBe("ev-1");
  expect(ids(h.batches[1])?.[0]).toBe(`ev-${230 - (KEEP_AT_MOST - SEND_AT) + 1}`);
  expect(ids(h.batches[2])?.at(-1)).toBe("ev-230");
});

it("counts nothing while nobody is signed in", async () => {
  const h = harness();
  h.sign(false);
  h.view(1);
  h.stats.search(search(1, "trek"));
  await h.stats.flush();
  expect(h.batches).toEqual([]);
});
