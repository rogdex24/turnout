/**
 * Load test of one popular show (review item X3), in process against a temp SQLite file:
 *
 *   bun run bench/hot-show.ts [--members 1000]
 *
 * N members arrive over simulated time. Each signs in through the real OTP routes (fake WhatsApp sender), gets an approved
 * profile and handle, registers a device, makes a plan for the same show and uploads a ticket; an operator on a second handle
 * approves tickets. Meanwhile the ticker runs passes back to back, N/2 members already in live groups for an earlier show poll
 * their thread every 5 simulated seconds and now and then post, a separate process holds short write transactions on the same
 * file (a sync or the admin), and the push sender hangs past the network timeout. At the end it prints latency per route, the
 * 5xx and 503 counts, the grouping pass time, how many were grouped and the push backlog, and checks the grouping invariants.
 *
 * Latency is timed around each in-process call, so it includes waiting behind the rest of the round on the one event loop
 * (every poller fires at the start of a round). Compare runs with it; do not quote it as a server's p95.
 *
 * `scripts/load-smoke.ts` is the other load check: thread polls against a real `serve` in real time. This one is the write path.
 * The test `test/hotShow.test.ts` runs it with 60 members.
 */

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import { runTickerPass } from "../src/app-api/ticker.js";
import type { PushSender } from "../src/app-api/vendors/push.js";
import { migrate } from "../src/migrate.js";
import { runGroupingPass } from "../src/social/groups.js";
import { submitHandle } from "../src/social/handles.js";
import { createMember } from "../src/social/members.js";
import type { Tunables } from "../src/social/model/tunables.js";
import { approveHandle, approveTicket } from "../src/social/operator.js";
import { TRANSITION_STEP, tick } from "../src/social/tick.js";
import { openDb } from "../src/utils/openDb.js";
import { type CallOptions, PHONES, testApp } from "../test/appHelpers.js";
import { cleanPng } from "../test/fixtures/tickets/index.js";
import { seedShow, waitingPlan } from "../test/helpers/socialFixture.js";

const SECOND = 1000;
const HOUR = 3_600_000;
/** The thread show is live (its thread open) for the whole run; the hot show is three days out, so plans and grouping are open. */
const THREAD_START = Date.parse("2026-11-17T16:00:00.000Z");
const RUN_START = THREAD_START - 2 * HOUR;
const HOT = "hot-show";
const THREAD_SHOW = "thread-show";
const SIDE_SHOW = "side-show";
const POLL_EVERY_MS = 5 * SECOND;
const WRITER_HOLD_MS = 20;
const WRITER_GAP_MS = 30;
const THREAD_GENDERS = ["woman", "man", "woman", "man", "non_binary", "woman"] as const;

/**
 * Ofcom keeps these UK ranges for drama (07700 900xxx, 0113 496 0xxx and so on), so no number here can belong to anyone.
 * 1,000 numbers each; the members and the thread clients share them.
 */
const DRAMA_PREFIXES = ["+447700900", "+441134960", "+441144960", "+441154960", "+441164960", "+441174960"];
const phoneOf = (index: number): string => {
  const prefix = DRAMA_PREFIXES[Math.floor(index / 1000)];
  if (prefix === undefined) throw new Error(`at most ${DRAMA_PREFIXES.length * 1000} phones`);
  return `${prefix}${String(index % 1000).padStart(3, "0")}`;
};

export interface HotShowOptions {
  members: number;
  /** Rounds of 5 simulated seconds over which the members arrive. */
  rounds?: number;
  /** How long a push send may hang before the ticker gives up on it (real time). */
  networkTimeoutMs?: number;
  /** Where the temp SQLite file goes. Default the system temp folder; the test uses RAM where there is some. */
  tmpRoot?: string;
}

export interface RouteStats {
  route: string;
  n: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  fiveXx: number;
  busy: number;
}

export interface HotShowResult {
  routes: RouteStats[];
  /** 5xx answers other than a 503 that carries Retry-After. */
  serverErrors: number;
  busy503: number;
  passes: number;
  tickMs: { p50: number; max: number };
  members: number;
  grouped: number;
  waiting: number;
  groups: number;
  pushBacklog: number;
  pushTimeouts: number;
  writerCommits: number;
  writerBusy: number;
  operatorBusy: number;
  /** Flows that did not finish and thread calls that did not succeed (an unexpected status), by step and status. */
  failedFlows: Record<string, number>;
  violations: string[];
  realMs: number;
}

const percentile = (sorted: number[], p: number): number =>
  sorted.length === 0 ? 0 : (sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] as number);

/** A push service that takes the messages and never answers, so every send runs into the ticker's network timeout. */
const stalledPush = (): PushSender => ({
  send: () => new Promise(() => {}),
  receipts: () => new Promise(() => {}),
});

/**
 * The second process: short write transactions on the same file until `stop` appears (or the file is gone, or the run that
 * started it died), then it prints what it did.
 */
function writer(path: string, stop: string): void {
  const db = openDb(path);
  const parent = process.ppid;
  let commits = 0;
  let busy = 0;
  const update = db.query("UPDATE event SET content_hash = ? WHERE id = ?");
  while (!existsSync(stop) && existsSync(path) && process.ppid === parent) {
    try {
      db.transaction(() => {
        update.run(`h${commits}`, SIDE_SHOW);
        Bun.sleepSync(WRITER_HOLD_MS);
      }).immediate();
      commits += 1;
    } catch {
      busy += 1;
    }
    Bun.sleepSync(WRITER_GAP_MS);
  }
  db.close();
  console.log(JSON.stringify({ commits, busy }));
}

export async function runHotShow(options: HotShowOptions): Promise<HotShowResult> {
  const dir = mkdtempSync(join(options.tmpRoot ?? tmpdir(), "turnout-hot-show-"));
  try {
    return await run(options, dir);
  } finally {
    // Stops the second process also when the run failed half way.
    writeFileSync(join(dir, "stop"), "");
    rmSync(dir, { recursive: true, force: true });
  }
}

async function run(options: HotShowOptions, dir: string): Promise<HotShowResult> {
  const started = performance.now();
  const n = options.members;
  const pollers = Math.max(6, Math.round(n / 2 / 6) * 6);
  if (n + pollers > DRAMA_PREFIXES.length * 1000) throw new Error("too many members for the drama ranges");
  const rounds = options.rounds ?? 20;
  const path = join(dir, "hot.sqlite");
  const stopFile = join(dir, "stop");
  const db = openDb(path);
  migrate(db);
  const hotPhones = Array.from({ length: n }, (_, i) => phoneOf(i));
  const pollerPhones = Array.from({ length: pollers }, (_, i) => phoneOf(n + i));
  const t = await testApp({
    db,
    start: new Date(THREAD_START - 50 * HOUR).toISOString(),
    env: { TEST_PHONE_ALLOWLIST: [...PHONES, ...hotPhones, ...pollerPhones].join(","), OTP_DAILY_CAP: "100000" },
  });
  const tun = t.app.config;
  tun.tunables = {
    ...tun.tunables,
    ticker: { ...tun.tunables.ticker, networkTimeoutSeconds: (options.networkTimeoutMs ?? 300) / 1000 },
  };
  const rules = tun.tunables;
  t.app.push = stalledPush();
  seedShow(db, { id: THREAD_SHOW, startsAt: new Date(THREAD_START).toISOString() });
  seedShow(db, { id: HOT, startsAt: new Date(THREAD_START + 70 * HOUR).toISOString() });
  seedShow(db, { id: SIDE_SHOW, startsAt: new Date(THREAD_START + 96 * HOUR).toISOString() });

  // The thread clients: grouped two days before their show, then the clock moves to T-2h and a tick makes the groups live.
  const pollerIds = pollerPhones.map((phone, i) => {
    const now = t.clock();
    const member = createMember(db, phone, now);
    db.query("UPDATE profile SET first_name = ?, gender = ?, photo_key = ? WHERE member_id = ?").run(
      `Thread${i}`,
      THREAD_GENDERS[i % THREAD_GENDERS.length] as string,
      `photos/thread-${i}.jpg`,
      member.id,
    );
    submitHandle(db, member.id, "instagram", `thread_${i}`, now, 99);
    approveHandle(db, member.id, now);
    return member.id;
  });
  for (const memberId of pollerIds) waitingPlan(db, memberId, THREAD_SHOW, t.clock());
  tick(db, t.clock());
  t.clock.set(new Date(RUN_START));
  tick(db, t.clock());

  // Every call is timed and counted under its route pattern. A 503 is retried after a pause, as the app does.
  const samples = new Map<string, { ms: number[]; fiveXx: number; busy: number }>();
  const call = async (route: string, method: string, path: string, opts: CallOptions = {}): Promise<Response> => {
    const entry = samples.get(route) ?? { ms: [], fiveXx: 0, busy: 0 };
    samples.set(route, entry);
    for (let attempt = 0; ; attempt++) {
      const begun = performance.now();
      const response = await t.call(method, path, opts);
      entry.ms.push(performance.now() - begun);
      if (response.status < 500) return response;
      if (response.status === 503 && response.headers.get("retry-after") !== null) entry.busy += 1;
      else entry.fiveXx += 1;
      if (response.status !== 503 || attempt === 2) return response;
      await Bun.sleep(20);
    }
  };
  const signIn = async (phone: string): Promise<string> => {
    const asked = await call("POST /auth/otp", "POST", "/auth/otp", { body: { phone, purpose: "sign_in" } });
    if (asked.status !== 200) throw new Flow("otp", asked.status);
    const { challengeId } = (await asked.json()) as { challengeId: string };
    const code = t.sender.lastCode(phone);
    const verified = await call("POST /auth/otp/verify", "POST", "/auth/otp/verify", {
      body: { challengeId, phone, code, noticeVersion: NOTICE_VERSION },
    });
    if (verified.status !== 200) throw new Flow("verify", verified.status);
    return ((await verified.json()) as { accessToken: string }).accessToken;
  };

  const groupOf = new Map(
    (db.query("SELECT member_id, group_id FROM group_member WHERE left_at IS NULL").all() as { member_id: string; group_id: string }[]).map(
      (r) => [r.member_id, r.group_id],
    ),
  );
  const clients = await Promise.all(
    pollerPhones.map(async (phone, i) => ({
      token: await signIn(phone),
      groupId: groupOf.get(pollerIds[i] as string) ?? "",
      after: undefined as string | undefined,
    })),
  );

  // The second process and the operator's own handle, as the admin opens one.
  const writerProcess = Bun.spawn([process.execPath, import.meta.path, "--writer", path, stopFile], { stdout: "pipe", stderr: "inherit" });
  const operatorDb = openDb(path);
  let operatorBusy = 0;
  const failedFlows: Record<string, number> = {};
  const png = cleanPng();

  const hotMember = async (i: number): Promise<void> => {
    try {
      const phone = hotPhones[i] as string;
      const token = await signIn(phone);
      const { id: memberId } = db.query("SELECT id FROM member WHERE phone_e164 = ?").get(phone) as { id: string };
      const gender = i % 10 < 4 ? "woman" : i % 10 < 9 ? "man" : "non_binary";
      const profile = await call("PATCH /me/profile", "PATCH", "/me/profile", {
        token,
        body: { firstName: `Hot${i}`, gender, groupPref: "open" },
      });
      if (profile.status !== 200) throw new Flow("profile", profile.status);
      // The photo route re-encodes an image and is not what this run measures: the key is written as it would leave it.
      db.query("UPDATE profile SET photo_key = ? WHERE member_id = ?").run(`photos/hot-${i}.jpg`, memberId);
      const handle = await call("PUT /me/handle", "PUT", "/me/handle", { token, body: { kind: "instagram", handle: `hot_${i}` } });
      if (handle.status !== 200) throw new Flow("handle", handle.status);
      operator(() => approveHandle(operatorDb, memberId, t.clock(), rules));
      const device = await call("POST /devices", "POST", "/devices", {
        token,
        body: { expoPushToken: `ExponentPushToken[hotshow${String(i).padStart(6, "0")}]`, platform: "android" },
      });
      if (device.status !== 201 && device.status !== 200) throw new Flow("device", device.status);
      const groupType = i % 10 === 0 ? "women_only" : "open";
      const made = await call("POST /plans", "POST", "/plans", { token, body: { eventId: HOT, groupType } });
      if (made.status !== 201) throw new Flow("plan", made.status);
      const { id: planId } = (await made.json()) as { id: string };
      const sent = await call("PUT /plans/:id/ticket", "PUT", `/plans/${planId}/ticket`, { token, rawBody: png });
      if (sent.status !== 200) throw new Flow("ticket", sent.status);
    } catch (error) {
      failed(error instanceof Flow ? `${error.step} ${error.status}` : `error ${error instanceof Error ? error.message : "unknown"}`);
    }
  };
  function failed(key: string): void {
    failedFlows[key] = (failedFlows[key] ?? 0) + 1;
  }
  /** An operator write on the second handle. One the lock refused is counted and left for the next round. */
  function operator(write: () => unknown): void {
    try {
      write();
    } catch (error) {
      if ((error as { code?: string }).code?.startsWith("SQLITE_BUSY")) operatorBusy += 1;
      else throw error;
    }
  }
  const approvePending = () => {
    const pending = operatorDb.query("SELECT id FROM ticket_proof WHERE status = 'pending' ORDER BY uploaded_at").all() as { id: string }[];
    for (const { id } of pending) operator(() => approveTicket(operatorDb, id, t.clock(), rules));
  };

  // The ticker runs a pass whenever the last one has finished, as `startTicker` does, but on simulated time.
  let ticking: Promise<unknown> | null = null;
  let passes = 0;
  const kickTicker = () => {
    if (ticking !== null) return;
    passes += 1;
    ticking = runTickerPass(t.app, "bench").finally(() => {
      ticking = null;
    });
  };

  let round = 0;
  const poll = (c: (typeof clients)[number], index: number) => async () => {
    const query = c.after === undefined ? "" : `?after=${c.after}`;
    const read = await call("GET /groups/:id/messages", "GET", `/groups/${c.groupId}/messages${query}`, { token: c.token });
    if (read.status === 200) {
      const { messages } = (await read.json()) as { messages: { id: string }[] };
      c.after = messages.at(-1)?.id ?? c.after;
    } else failed(`poll ${read.status}`);
    if ((round + index) % 12 === 0) {
      const posted = await call("POST /groups/:id/messages", "POST", `/groups/${c.groupId}/messages`, {
        token: c.token,
        body: { body: `see you at round ${round}`, clientId: `client-${index}-${round}` },
      });
      if (posted.status !== 201) failed(`post ${posted.status}`);
    }
  };

  const perRound = Math.ceil(n / rounds);
  const drainRounds = 6;
  for (round = 0; round < rounds + drainRounds; round++) {
    approvePending();
    kickTicker();
    const arriving = round < rounds ? Array.from({ length: Math.min(perRound, n - round * perRound) }, (_, k) => round * perRound + k) : [];
    await Promise.all([...arriving.map((i) => hotMember(i)), ...clients.map((c, i) => poll(c, i)())]);
    t.clock.advance(POLL_EVERY_MS);
  }
  // Settle: the last tickets approved, then passes until nothing more is placed.
  approvePending();
  await ticking;
  for (let k = 0; k < 2; k++) {
    kickTicker();
    await ticking;
  }

  writeFileSync(stopFile, "");
  const writerOut = await new Response(writerProcess.stdout).text();
  await writerProcess.exited;
  const writerStats = JSON.parse(writerOut.trim().split("\n").at(-1) ?? "{}") as { commits?: number; busy?: number };

  const violations = checkInvariants(db, rules, t.clock());
  const routes = [...samples.entries()].map(([route, s]): RouteStats => {
    const sorted = [...s.ms].sort((a, b) => a - b);
    return {
      route,
      n: sorted.length,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99),
      max: sorted.at(-1) ?? 0,
      fiveXx: s.fiveXx,
      busy: s.busy,
    };
  });
  const tickMs = t.logs
    .filter((l) => l.method === "TICK" && l.route === TRANSITION_STEP && l.status === 200)
    .map((l) => l.ms)
    .sort((a, b) => a - b);
  const count = (sql: string) => (db.query(sql).get(HOT) as { n: number }).n;
  const result: HotShowResult = {
    routes,
    serverErrors: routes.reduce((sum, r) => sum + r.fiveXx, 0),
    busy503: routes.reduce((sum, r) => sum + r.busy, 0),
    passes,
    tickMs: { p50: percentile(tickMs, 0.5), max: tickMs.at(-1) ?? 0 },
    members: n,
    grouped: count("SELECT COUNT(*) AS n FROM plan WHERE event_id = ? AND state = 'group_confirmed'"),
    waiting: count("SELECT COUNT(*) AS n FROM plan WHERE event_id = ? AND state = 'finding_group'"),
    groups: count("SELECT COUNT(*) AS n FROM show_group WHERE event_id = ?"),
    pushBacklog: (db.query("SELECT COUNT(*) AS n FROM notice WHERE push_state IN ('pending', 'sending')").get() as { n: number }).n,
    pushTimeouts: t.logs.filter((l) => l.method === "TICK" && l.route === "push" && l.status === 500).length,
    writerCommits: writerStats.commits ?? 0,
    writerBusy: writerStats.busy ?? 0,
    operatorBusy,
    failedFlows,
    violations,
    realMs: performance.now() - started,
  };
  operatorDb.close();
  db.close();
  return result;
}

class Flow extends Error {
  constructor(
    readonly step: string,
    readonly status: number,
  ) {
    super(`${step} answered ${status}`);
  }
}

/** The rules a grouping must keep, read back from the database. Each broken one is a line. */
function checkInvariants(db: ReturnType<typeof openDb>, t: Tunables, now: Date): string[] {
  const out: string[] = [];
  const twice = db.query("SELECT member_id FROM group_member WHERE left_at IS NULL GROUP BY member_id HAVING COUNT(*) > 1").all() as {
    member_id: string;
  }[];
  if (twice.length > 0) out.push(`${twice.length} members are in two groups`);
  const groups = db.query("SELECT id, group_type FROM show_group WHERE event_id = ? AND state = 'confirmed'").all(HOT) as {
    id: string;
    group_type: string;
  }[];
  for (const g of groups) {
    const genders = (
      db
        .query(
          "SELECT p.gender FROM group_member gm JOIN profile p ON p.member_id = gm.member_id WHERE gm.group_id = ? AND gm.left_at IS NULL",
        )
        .all(g.id) as { gender: string }[]
    ).map((r) => r.gender);
    const size = genders.length;
    if (size > t.groupSize.max || size < t.groupSize.min) out.push(`group ${g.id} has ${size} members`);
    if (g.group_type === "women_only" && genders.includes("man")) out.push(`women-only group ${g.id} has a man`);
    if (g.group_type === "open") {
      const cap = t.genderCaps[Math.max(size, t.groupSize.min)] ?? Number.POSITIVE_INFINITY;
      for (const gender of new Set(genders)) {
        if (genders.filter((x) => x === gender).length > cap) out.push(`group ${g.id} has more than ${cap} ${gender}`);
      }
    }
  }
  const plans = db
    .query(
      `SELECT p.state, p.group_id, gm.group_id AS member_of FROM plan p
       LEFT JOIN group_member gm ON gm.plan_id = p.id AND gm.left_at IS NULL WHERE p.event_id = ?`,
    )
    .all(HOT) as { state: string; group_id: string | null; member_of: string | null }[];
  const stuck = plans.filter((p) => p.state !== "group_confirmed" && p.state !== "finding_group");
  if (stuck.length > 0)
    out.push(`${stuck.length} plans are neither grouped nor waiting (${[...new Set(stuck.map((p) => p.state))].join(", ")})`);
  const mismatched = plans.filter((p) => p.state === "group_confirmed" && (p.group_id === null || p.group_id !== p.member_of));
  if (mismatched.length > 0) out.push(`${mismatched.length} grouped plans do not match their group membership`);
  // Whoever still waits has the reason that no group the rules allow can take them: one more pass places nobody.
  const again = runGroupingPass(db, HOT, now, t);
  if (again.created + again.joined > 0) out.push(`a further pass still placed ${again.created} new groups and ${again.joined} joins`);
  return out;
}

export function formatResult(r: HotShowResult): string {
  const ms = (v: number) => v.toFixed(1).padStart(8);
  const lines = [
    `hot show: ${r.members} members, ${r.passes} ticker passes, ${(r.realMs / 1000).toFixed(1)} s real`,
    "",
    `${"route".padEnd(28)}${"n".padStart(6)}${"p50 ms".padStart(8)}${"p95 ms".padStart(8)}${"p99 ms".padStart(8)}${"max ms".padStart(8)}${"5xx".padStart(5)}${"503".padStart(5)}`,
    ...r.routes.map(
      (s) =>
        `${s.route.padEnd(28)}${String(s.n).padStart(6)}${ms(s.p50)}${ms(s.p95)}${ms(s.p99)}${ms(s.max)}${String(s.fiveXx).padStart(5)}${String(s.busy).padStart(5)}`,
    ),
    "",
    `5xx (not a busy 503): ${r.serverErrors}   503 busy with Retry-After: ${r.busy503}`,
    `ticker transition step (grouping): p50 ${r.tickMs.p50} ms, max ${r.tickMs.max} ms`,
    `grouped ${r.grouped} of ${r.members} in ${r.groups} groups, ${r.waiting} waiting`,
    `push backlog after the run: ${r.pushBacklog} notices (${r.pushTimeouts} push steps timed out)`,
    `second process: ${r.writerCommits} write transactions, ${r.writerBusy} busy; operator handle busy: ${r.operatorBusy}`,
    `flows that did not finish: ${Object.keys(r.failedFlows).length === 0 ? "none" : JSON.stringify(r.failedFlows)}`,
    `invariants: ${r.violations.length === 0 ? "all hold" : r.violations.join("; ")}`,
  ];
  return lines.join("\n");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === "--writer") writer(args[1] as string, args[2] as string);
  else {
    const at = args.indexOf("--members");
    const members = at >= 0 ? Number(args[at + 1]) : 1000;
    if (!Number.isInteger(members) || members < 6) throw new Error("--members must be a whole number of at least 6");
    const result = await runHotShow({ members });
    console.log(formatResult(result));
    if (result.violations.length > 0 || result.serverErrors > 0 || Object.keys(result.failedFlows).length > 0) process.exit(1);
  }
}
