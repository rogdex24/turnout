import { describe, expect, test } from "bun:test";
import { ALERT_TIMEOUT_MS, type Alerts, createAlerts, recordingAlerts } from "../src/app-api/alerts.js";
import { checkSources, housekeeping, sweepFiles, sweepRows } from "../src/app-api/housekeeping.js";
import { createAppContext } from "../src/app-api/index.js";
import { SOURCE_ADAPTERS } from "../src/ingestion/sources/registry.js";
import type { SourceAdapter } from "../src/ingestion/sources/types.js";
import { failRun, runSync } from "../src/ingestion/sync.js";
import { addNotice } from "../src/social/notices.js";
import { item } from "./adminHelpers.js";
import { PHONES, testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";

const count = (db: import("bun:sqlite").Database, table: string): number =>
  (db.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe("housekeeping", () => {
  test("old challenges, long-dead sessions and finished counters go; fresh rows and the send counter stay", async () => {
    const t = await testApp();
    await t.signIn(PHONES[0] as string);
    expect(count(t.db, "otp_challenge")).toBe(1);
    sweepRows(t.db, t.clock(), 7);
    expect(count(t.db, "otp_challenge")).toBe(1);
    expect(count(t.db, "auth_session")).toBe(1);
    const buckets = count(t.db, "rate_bucket");
    t.clock.advance(2 * 24 * 60 * 60 * 1000);
    sweepRows(t.db, t.clock(), 7);
    expect(count(t.db, "otp_challenge")).toBe(0);
    expect(count(t.db, "auth_session")).toBe(1);
    // Every window is over; only the send counter (kept 62 days) is left.
    const left = t.db.query("SELECT bucket_key FROM rate_bucket").all() as { bucket_key: string }[];
    expect(buckets).toBeGreaterThan(1);
    expect(left.map((row) => row.bucket_key)).toEqual(["otp:sends"]);
    t.clock.advance(65 * 24 * 60 * 60 * 1000);
    sweepRows(t.db, t.clock(), 7);
    expect(count(t.db, "rate_bucket")).toBe(0);
    expect(count(t.db, "auth_session")).toBe(0);
  });

  test("a revoked session is kept for the retention period, then goes", async () => {
    const t = await testApp();
    const tokens = await t.signIn(PHONES[0] as string);
    await t.call("POST", "/auth/sign-out", { token: tokens.accessToken });
    t.clock.advance(6 * 24 * 60 * 60 * 1000);
    sweepRows(t.db, t.clock(), 7);
    expect(count(t.db, "auth_session")).toBe(1);
    t.clock.advance(2 * 24 * 60 * 60 * 1000);
    sweepRows(t.db, t.clock(), 7);
    expect(count(t.db, "auth_session")).toBe(0);
  });

  test("the file sweep deletes files no profile points at, once a day, and only after the grace hour", async () => {
    const t = await testApp();
    await t.app.store.put("photos/orphan/one.jpg", new Uint8Array([1, 2, 3]), "image/jpeg");
    expect(await sweepFiles(t.app, t.clock())).toEqual([]);
    await t.app.store.put("photos/orphan/two.jpg", new Uint8Array([1, 2, 3]), "image/jpeg");
    // Already ran today, so even after the grace hour nothing goes until tomorrow.
    t.clock.advance(2 * 60 * 60 * 1000);
    expect(await sweepFiles(t.app, t.clock())).toEqual([]);
    t.clock.advance(24 * 60 * 60 * 1000);
    expect((await sweepFiles(t.app, t.clock())).sort()).toEqual(["photos/orphan/one.jpg", "photos/orphan/two.jpg"]);
    expect(await t.app.store.list("")).toHaveLength(0);
  });

  test("the file sweep leaves objects outside photos/ and tickets/ alone", async () => {
    const t = await testApp();
    await t.app.store.put("photos/orphan.jpg", new Uint8Array([1]), "image/jpeg");
    await t.app.store.put("exports/p1/t.png", new Uint8Array([1]), "image/png");
    t.clock.advance(2 * 60 * 60 * 1000);
    expect(await sweepFiles(t.app, t.clock())).toEqual(["photos/orphan.jpg"]);
    expect((await t.app.store.list("")).map((entry) => entry.key)).toEqual(["exports/p1/t.png"]);
  });

  test("the file sweep removes the go-together ticket files left in the store", async () => {
    const t = await testApp();
    await t.app.store.put("tickets/plan/a.jpg", new Uint8Array([1]), "image/jpeg");
    t.clock.advance(2 * 60 * 60 * 1000);
    expect(await sweepFiles(t.app, t.clock())).toEqual(["tickets/plan/a.jpg"]);
  });

  test("a pass that fails does not use up the day: the next tick tries again, and a good pass then marks it done", async () => {
    const t = await testApp();
    await t.app.store.put("photos/orphan.jpg", new Uint8Array([1]), "image/jpeg");
    t.clock.advance(2 * 60 * 60 * 1000);
    const list = t.app.store.list;
    t.app.store.list = async () => {
      throw new Error("store down");
    };
    await expect(sweepFiles(t.app, t.clock())).rejects.toThrow("store down");
    expect(t.db.query("SELECT 1 FROM rate_bucket WHERE bucket_key = 'sweep:files'").get()).toBeNull();
    t.app.store.list = list;
    expect(await sweepFiles(t.app, t.clock())).toEqual(["photos/orphan.jpg"]);
    expect(t.db.query("SELECT 1 FROM rate_bucket WHERE bucket_key = 'sweep:files'").get()).not.toBeNull();
    expect(await sweepFiles(t.app, t.clock())).toEqual([]);
  });

  test("a store that never answers is given up, told once, and tried again on the next tick", async () => {
    const t = await testApp();
    t.app.config.tunables.ticker.networkTimeoutSeconds = 0.05;
    const list = t.app.store.list;
    t.app.store.list = () => new Promise(() => {});
    await housekeeping(t.app);
    expect(t.alerts.sent).toEqual([{ kind: "ticker_step housekeeping", text: "a housekeeping step failed with Error" }]);
    t.app.store.list = list;
    await t.app.store.put("photos/orphan.jpg", new Uint8Array([1]), "image/jpeg");
    t.clock.advance(2 * 60 * 60 * 1000);
    expect(await sweepFiles(t.app, t.clock())).toEqual(["photos/orphan.jpg"]);
  });

  test("a step that throws does not stop the others", async () => {
    const t = await testApp();
    t.app.store.list = async () => {
      throw new Error("store down");
    };
    t.db.query("INSERT INTO rate_bucket (bucket_key, window_start, window_seconds, count) VALUES ('old', 0, 60, 1)").run();
    await housekeeping(t.app);
    expect(t.db.query("SELECT 1 FROM rate_bucket WHERE bucket_key = 'old'").get()).toBeNull();
    expect(t.logs.some((entry) => entry.route === "housekeeping" && entry.error === "Error")).toBe(true);
    expect(JSON.stringify(t.logs)).not.toContain("store down");
  });
});

describe("a source with no good sync", () => {
  const HOUR = 60 * 60 * 1000;

  async function world() {
    const t = await testApp();
    const posted: string[] = [];
    const fetch = async (_url: string, init: RequestInit) => {
      posted.push(JSON.parse(String(init.body)).text);
      return new Response();
    };
    t.app.alerts = createAlerts({ db: t.db, now: t.clock, fetch, webhookUrl: "https://hooks.example.com/alert" });
    let events = 0;
    const adapter = (name: string, ok: () => boolean) => ({
      name,
      async fetch() {
        events += 1;
        if (!ok()) throw new Error("a detail nobody is told");
        return [item(`${name}-${events}`)];
      },
    });
    return { t, posted, adapter };
  }
  const run = (t: Awaited<ReturnType<typeof testApp>>, adapters: SourceAdapter[]) => runSync({ db: t.db, now: t.clock, adapters });

  test("is told by name after 13 hours, once a day, until it works again, with no message of the failure", async () => {
    const { t, posted, adapter } = await world();
    let up = true;
    const adapters = [adapter("luma", () => up), adapter("district", () => true)];
    await run(t, adapters);
    up = false;
    for (let hour = 1; hour <= 40; hour += 1) {
      t.clock.advance(HOUR);
      if (hour % 6 === 0) await run(t, adapters);
      await housekeeping(t.app);
      await housekeeping(t.app);
      expect(posted).toHaveLength(hour < 14 ? 0 : hour < 38 ? 1 : 2);
    }
    expect(posted).toEqual([
      "[turnout alert] source_stale luma: no good sync of luma for 14 hours; its events are getting old",
      "[turnout alert] source_stale luma: no good sync of luma for 38 hours; its events are getting old",
    ]);
    up = true;
    await run(t, adapters);
    t.clock.advance(12 * HOUR);
    await housekeeping(t.app);
    expect(posted).toHaveLength(2);
  });

  test("is told as well when no run started at all, or each one was killed", async () => {
    const { t, posted, adapter } = await world();
    await run(t, [adapter("luma", () => true)]);
    t.clock.advance(6 * HOUR);
    // Its source was read, and then the run was stopped before anything was stored.
    t.db.query("INSERT INTO sync_run (id, started_at, state) VALUES ('killed', ?, 'running')").run(t.clock().toISOString());
    t.db.query("INSERT INTO sync_run_source (sync_run_id, source, outcome) VALUES ('killed', 'luma', 'ok')").run();
    failRun(t.db, "killed", "stopped by SIGTERM", t.clock());
    t.clock.advance(8 * HOUR);
    await housekeeping(t.app);
    expect(posted).toEqual(["[turnout alert] source_stale luma: no good sync of luma for 14 hours; its events are getting old"]);
  });

  test("is quiet on a fresh database, and for a source that is disabled, runs only when named or never worked", async () => {
    const { t, posted, adapter } = await world();
    t.clock.advance(100 * HOUR);
    await housekeeping(t.app);
    const agent = SOURCE_ADAPTERS.find((one) => one.optIn)?.name as string;
    await run(t, [adapter("district", () => true), adapter(agent, () => true), adapter("luma", () => false)]);
    t.db.query("UPDATE source SET is_enabled = 0 WHERE key = 'district'").run();
    t.clock.advance(100 * HOUR);
    await housekeeping(t.app);
    expect(posted).toEqual([]);
  });

  test("is told again on the next tick when the webhook did not take it", async () => {
    const { t, adapter } = await world();
    await run(t, [adapter("luma", () => true)]);
    t.clock.advance(14 * HOUR);
    let status = 503;
    const posted: number[] = [];
    const fetch = async () => {
      posted.push(status);
      return new Response(null, { status });
    };
    const write = () => {};
    t.app.alerts = createAlerts({ db: t.db, now: t.clock, fetch, webhookUrl: "https://hooks.example.com/alert", write });
    await expect(checkSources(t.app, t.clock())).rejects.toThrow("503");
    status = 200;
    await checkSources(t.app, t.clock());
    await checkSources(t.app, t.clock());
    expect(posted).toEqual([503, 200]);
  });
});

describe("the retention sweeps for the M3 tables", () => {
  const DAY = 24 * 60 * 60 * 1000;

  test("notices and their push deliveries go after 30 days, newer ones stay", async () => {
    const t = await testApp();
    const a = await memberSession(t, 0);
    const old = addNotice(t.db, {
      memberId: a.memberId,
      kind: "ticket_approved",
      planId: null,
      groupId: null,
      dedupeKey: "old",
      now: t.clock(),
    });
    t.db
      .query(
        "INSERT INTO device (id, member_id, session_id, expo_token, platform, created_at, last_seen_at) VALUES ('d1', ?1, (SELECT id FROM auth_session WHERE member_id = ?1 LIMIT 1), 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]', 'android', ?2, ?2)",
      )
      .run(a.memberId, t.clock().toISOString());
    t.db
      .query(
        "INSERT INTO push_delivery (id, notice_id, device_id, expo_ticket_id, state, created_at) VALUES ('p1', ?, 'd1', 't1', 'delivered', ?)",
      )
      .run(old, t.clock().toISOString());
    t.clock.advance(29 * DAY);
    sweepRows(t.db, t.clock(), 7);
    expect([count(t.db, "notice"), count(t.db, "push_delivery")]).toEqual([1, 1]);
    t.clock.advance(2 * DAY);
    const fresh = addNotice(t.db, {
      memberId: a.memberId,
      kind: "head_over",
      planId: null,
      groupId: null,
      dedupeKey: "new",
      now: t.clock(),
    });
    sweepRows(t.db, t.clock(), 7);
    expect([count(t.db, "notice"), count(t.db, "push_delivery")]).toEqual([1, 0]);
    expect((t.db.query("SELECT id FROM notice").get() as { id: string }).id).toBe(fresh as string);
  });

  test("sent alerts go after 30 days and operator actions after a year", async () => {
    const t = await testApp();
    t.db.query("INSERT INTO alert_sent (alert_key, sent_at) VALUES ('k', ?)").run(t.clock().toISOString());
    t.db
      .query(
        "INSERT INTO operator_action (id, action, subject_kind, subject_id, created_at) VALUES ('o1', 'approve_ticket', 'ticket', 'x', ?)",
      )
      .run(t.clock().toISOString());
    t.clock.advance(31 * DAY);
    sweepRows(t.db, t.clock(), 7);
    expect([count(t.db, "alert_sent"), count(t.db, "operator_action")]).toEqual([0, 1]);
    t.clock.advance(335 * DAY);
    sweepRows(t.db, t.clock(), 7);
    expect(count(t.db, "operator_action")).toBe(0);
  });

  test("searches go after a year, and yesterday's viewer salt goes with the next pass", async () => {
    const t = await testApp();
    t.db.query("INSERT INTO search_log (id, at, text, results, place) VALUES ('s1', ?, 'trek', 0, 'app')").run(t.clock().toISOString());
    t.db.query("INSERT INTO view_salt (day, salt) VALUES ('2026-10-27', 'a'), ('2026-10-28', 'b')").run();
    await housekeeping(t.app); // 27 October in IST
    expect([count(t.db, "search_log"), count(t.db, "view_salt")]).toEqual([1, 2]);
    t.clock.advance(DAY);
    await housekeeping(t.app);
    expect(t.db.query("SELECT day FROM view_salt").all()).toEqual([{ day: "2026-10-28" }]);
    t.clock.advance(364 * DAY);
    await housekeeping(t.app);
    expect(count(t.db, "search_log")).toBe(1);
    t.clock.advance(1000);
    await housekeeping(t.app);
    expect(count(t.db, "search_log")).toBe(0);
  });

  test("housekeeping applies the notice retention from the tunables", async () => {
    const t = await testApp();
    const a = await memberSession(t, 0);
    addNotice(t.db, { memberId: a.memberId, kind: "head_over", planId: null, groupId: null, dedupeKey: "old", now: t.clock() });
    t.clock.advance(t.app.config.tunables.noticeRetentionDays * DAY + 1000);
    await housekeeping(t.app);
    expect(count(t.db, "notice")).toBe(0);
  });
});

describe("alerts", () => {
  test("a kind repeats at most once an hour, goes to the webhook, and falls back to the log when it fails", async () => {
    const t = await testApp();
    const posted: { url: string; body: string }[] = [];
    const written: string[] = [];
    let status = 200;
    const alerts = createAlerts({
      db: t.db,
      now: t.clock,
      webhookUrl: "https://hooks.example.com/alert",
      write: (line) => written.push(line),
      fetch: async (url, init) => {
        posted.push({ url, body: String(init?.body) });
        return new Response("", { status });
      },
    });
    await alerts.notify("a", "first");
    await alerts.notify("a", "again");
    await alerts.notify("b", "other");
    await alerts.idle();
    expect(posted).toHaveLength(2);
    expect(JSON.parse(posted[0]?.body ?? "{}")).toEqual({ text: "[turnout alert] a: first" });
    t.clock.advance(61 * 60 * 1000);
    status = 500;
    await alerts.notify("a", "later");
    await alerts.idle();
    expect(posted).toHaveLength(3);
    expect(written).toHaveLength(1);
    expect(written[0]).toContain("answered 500");
  });

  test("a webhook that never answers does not hold notify, and is cut off with a signal that aborts", async () => {
    const t = await testApp();
    const written: string[] = [];
    let signal: AbortSignal | null | undefined;
    const alerts = createAlerts({
      db: t.db,
      now: t.clock,
      webhookUrl: "https://hooks.example.com/alert",
      write: (line) => written.push(line),
      timeoutMs: 40,
      fetch: (_url, init) => {
        signal = init.signal;
        return new Promise<Response>((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      },
    });
    const started = performance.now();
    await alerts.notify("slow", "text");
    expect(performance.now() - started).toBeLessThan(30);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);
    await alerts.idle();
    expect(signal?.aborted).toBe(true);
    expect(written).toEqual(["[turnout alert] slow: text (the alert webhook could not be reached)"]);
  });

  test("deliver waits for the webhook, throws on an error status or a timeout, and a failed kind is not held back for the hour", async () => {
    const t = await testApp();
    let status = 503;
    let hang = false;
    const posted: string[] = [];
    const alerts = createAlerts({
      db: t.db,
      now: t.clock,
      webhookUrl: "https://hooks.example.com/alert",
      write: () => {},
      timeoutMs: 30,
      fetch: (_url, init) => {
        posted.push(String(init?.body));
        if (hang) return new Promise<Response>((_r, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
        return Bun.sleep(5).then(() => new Response("", { status }));
      },
    });
    await expect(alerts.deliver("k", "text")).rejects.toThrow("503");
    hang = true;
    await expect(alerts.deliver("k", "text")).rejects.toThrow();
    hang = false;
    status = 200;
    await alerts.deliver("k", "text");
    await alerts.deliver("k", "text");
    expect(posted).toHaveLength(3);
  });

  test("the default timeout is 5 seconds", () => {
    expect(ALERT_TIMEOUT_MS).toBe(5000);
  });

  test("without a webhook the alert goes to the log", async () => {
    const t = await testApp();
    const written: string[] = [];
    await createAlerts({
      db: t.db,
      now: t.clock,
      webhookUrl: null,
      write: (line) => written.push(line),
      fetch: async () => new Response(""),
    }).notify("k", "text");
    expect(written).toEqual(["[turnout alert] k: text"]);
    expect(recordingAlerts().sent).toEqual([]);
  });

  test("the hourly throttle survives a restart: a new app context on the same database holds the kind back until the hour is over", async () => {
    const t = await testApp();
    const posted: string[] = [];
    const fetch = async (_url: string, init: RequestInit) => {
      posted.push(String(init.body));
      return new Response("", { status: 200 });
    };
    const env = { TURNOUT_ENV: "test", OPERATOR_ALERT_WEBHOOK_URL: "https://hooks.example.com/alert" };
    const start = async () => {
      const app = await createAppContext({ db: t.db, now: t.clock, fetch, env });
      return app.alerts as Alerts & { idle(): Promise<void> };
    };
    const first = await start();
    await first.notify("server_error /me", "one");
    await first.deliver("ticker_step tick", "one");
    await first.idle();
    // The process restarts.
    t.clock.advance(10 * 60 * 1000);
    const second = await start();
    await second.notify("server_error /me", "two");
    await second.deliver("ticker_step tick", "two");
    await second.idle();
    expect(posted).toHaveLength(2);
    t.clock.advance(51 * 60 * 1000);
    const third = await start();
    await third.notify("server_error /me", "three");
    await third.idle();
    expect(posted).toHaveLength(3);
    expect(posted[2]).toContain("three");
  });
});
