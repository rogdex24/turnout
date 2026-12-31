import { NOTICE_CHANNEL, NOTICE_PUSH_TEXT, pushGroupKey } from "@turnout/contract/app/notices";
import { queueEventReminders, queueNewDateNotices } from "../social/activity.js";
import { queueEventChanges } from "../social/eventChanges.js";
import { deleteEndedGoingAlone } from "../social/goingAlone.js";
import {
  expireReceipts,
  type PushClaim,
  type PushResult,
  planPushes,
  receiptsDue,
  recordPushResults,
  recordReceipt,
  releaseClaims,
} from "../social/pushes.js";
import { queueReviewRequests } from "../social/reviews.js";
import { clearStartedRsvpDetails } from "../social/rsvp.js";
import { acquireLease, finishLease, HEALTH_STEP, recordStep, TICK_LEASE } from "../social/tick.js";
import { withTimeout } from "../utils/http.js";
import type { AppContext } from "./context.js";
import { housekeeping } from "./housekeeping.js";
import { describeFailure, failedAt, sqliteCode } from "./http.js";
import type { PushMessage } from "./vendors/push.js";

export interface PassResult {
  /** False when another process held the lease, so this one did nothing. */
  ran: boolean;
}

function logFailure(app: AppContext, step: string, error: unknown): void {
  app.log({
    at: app.now().toISOString(),
    method: "TICK",
    route: step,
    status: 500,
    ms: 0,
    error: error instanceof Error ? error.name : "unknown",
    code: sqliteCode(error),
    where: failedAt(error),
  });
}

/** Tells the operator a ticker step failed: the step and the error class only. The alert kind repeats at most once an hour. */
async function alertFailure(app: AppContext, step: string, error: unknown): Promise<void> {
  const name = error instanceof Error ? error.name : "unknown";
  await app.alerts.notify(`ticker_step ${step}`, `the ${step} step failed with ${describeFailure(name, sqliteCode(error))}`);
}

/** Refusals that are no fault of ours: a phone without the app, a receipt that never came, one phone that got too many. */
const EXPECTED_REFUSALS: ReadonlySet<string> = new Set(["DeviceNotRegistered", "no_receipt", "MessageRateExceeded"]);

/** Tells the operator that the push service refused a push, or could not deliver one. The notice still counts as sent, so nothing else would. */
function alertRefusal(app: AppContext, answer: { ok: true } | { ok: false; errorCode: string }): void {
  if (answer.ok || EXPECTED_REFUSALS.has(answer.errorCode)) return;
  void app.alerts.notify(`push_${answer.errorCode}`, `pushes do not reach phones: the push service says ${answer.errorCode}`);
}

/**
 * Sends the pending notices, claimed first so a second holder does not send them too. A send that cannot reach the push service
 * releases the claims and leaves them pending, to be tried again until they go stale. Results are recorded against the claim
 * they answer, also when they arrive after the pass stopped waiting, so a late answer never changes a newer claim.
 */
async function sendPushes(app: AppContext, now: Date, timeoutMs: number): Promise<Record<string, number>> {
  const ticker = app.config.tunables.ticker;
  const platforms = (["android", "ios"] as const).filter((p) => app.config.push[p]);
  const plan = planPushes(app.db, now, platforms, ticker.leaseSeconds);
  const messages: PushMessage[] = [];
  const owners: { claim: PushClaim; deviceId: string }[] = [];
  for (const { notice, devices } of plan.jobs) {
    const text = NOTICE_PUSH_TEXT[notice.kind];
    const ttlSeconds = Math.max(60, Math.floor((Date.parse(notice.stale_after) - now.getTime()) / 1000));
    // Invariant: planPushes sets claimed_at on every job it returns.
    const claim = { noticeId: notice.id, claimedAt: notice.claimed_at as string };
    for (const device of devices) {
      messages.push({
        token: device.expo_token,
        title: text.title,
        body: text.body,
        data: { kind: notice.kind, noticeId: notice.id, planId: notice.plan_id, eventId: notice.event_id },
        ttlSeconds,
        channelId: NOTICE_CHANNEL[notice.kind],
        groupKey: pushGroupKey(notice.kind, notice.plan_id),
      });
      owners.push({ claim, deviceId: device.id });
    }
  }
  const counts = { notices: plan.jobs.length, messages: messages.length, backlog: pushBacklog(app.db) };
  if (messages.length === 0) return counts;
  const claims = [...new Map(owners.map((o) => [o.claim.noticeId, o.claim])).values()];
  const record = (answers: Awaited<ReturnType<typeof app.push.send>>) => {
    const byNotice = new Map<string, { claim: PushClaim; results: PushResult[] }>();
    answers.forEach((answer, index) => {
      const owner = owners[index];
      if (owner === undefined) return;
      alertRefusal(app, answer);
      const result: PushResult = answer.ok
        ? { deviceId: owner.deviceId, ticketId: answer.ticketId, errorCode: null, gone: false }
        : { deviceId: owner.deviceId, ticketId: null, errorCode: answer.errorCode, gone: answer.gone };
      const entry = byNotice.get(owner.claim.noticeId) ?? { claim: owner.claim, results: [] };
      entry.results.push(result);
      byNotice.set(owner.claim.noticeId, entry);
    });
    const at = app.now();
    const retry = { baseSeconds: ticker.pushRetryBaseSeconds, maxSeconds: ticker.pushRetryMaxSeconds };
    for (const { claim, results } of byNotice.values()) {
      try {
        recordPushResults(app.db, claim, results, at, retry);
      } catch (error) {
        // One notice that cannot be recorded keeps its claim until it lapses; the others are still recorded.
        logFailure(app, "push-record", error);
      }
    }
    releaseClaims(
      app.db,
      claims.filter((c) => !byNotice.has(c.noticeId)),
    );
  };
  const sending = app.push.send(messages).then(record, (error: unknown) => {
    releaseClaims(app.db, claims);
    throw error;
  });
  await withTimeout(sending, timeoutMs);
  return counts;
}

/** Notices waiting for a push, for the log: a number that grows pass after pass means the sender cannot keep up. */
function pushBacklog(db: AppContext["db"]): number {
  return (db.query("SELECT COUNT(*) AS n FROM notice WHERE push_state IN ('pending', 'sending')").get() as { n: number }).n;
}

/** Reads the receipts Expo has by now, once each, and switches off devices that are gone. */
async function readReceipts(app: AppContext, now: Date, timeoutMs: number): Promise<void> {
  const due = receiptsDue(app.db, now, app.config.tunables.ticker.receiptDelayMinutes);
  if (due.length > 0) {
    const found = await withTimeout(app.push.receipts(due.map((d) => d.ticketId)), timeoutMs);
    for (const item of due) {
      const outcome = found.get(item.ticketId);
      if (outcome === undefined) continue;
      recordReceipt(app.db, item, outcome, now);
      alertRefusal(app, outcome);
    }
  }
  expireReceipts(app.db, now);
}

/**
 * One pass of the ticker: the guide notices (events that moved or are called off, saved-event reminders, new dates from follows, review requests), the going-alone cleanup, the pushes, the receipts and the housekeeping. Only the process that holds the lease runs it. The lease is renewed before each step and each network call
 * is cut off after `networkTimeoutSeconds`, so a step never outlives the lease; a pass that finds the lease taken stops. The
 * lease is given up when the pass ends. Each step is independent, so one failing (the push service is down) does not stop the
 * others, and each step's last success and failure are recorded for the health check.
 */
export async function runTickerPass(app: AppContext, holder: string): Promise<PassResult> {
  const t = app.config.tunables;
  const timeoutMs = t.ticker.networkTimeoutSeconds * 1000;
  const renew = () => acquireLease(app.db, TICK_LEASE, holder, app.now(), t.ticker.leaseSeconds);
  if (!renew()) return { ran: false };
  const steps: [string, () => unknown][] = [
    // Before the push step, so a notice written here goes out in the same pass.
    ["event-changes", () => ({ written: queueEventChanges(app.db, app.now(), t) })],
    ["event-reminders", () => ({ written: queueEventReminders(app.db, app.now(), t) })],
    ["new-dates", () => ({ written: queueNewDateNotices(app.db, app.now(), t) })],
    ["review-requests", () => ({ added: queueReviewRequests(app.db, app.now(), t) })],
    // No first name is kept once its event has ended.
    ["going-alone-cleanup", () => ({ removed: deleteEndedGoingAlone(app.db, app.now(), t) })],
    // Nor the Instagram name given for its host.
    ["rsvp-cleanup", () => ({ cleared: clearStartedRsvpDetails(app.db, app.now()) })],
    ["push", () => sendPushes(app, app.now(), timeoutMs)],
    ["receipts", () => readReceipts(app, app.now(), timeoutMs)],
    [HEALTH_STEP, () => housekeeping(app)],
  ];
  try {
    for (const [name, step] of steps) {
      if (!renew()) break;
      const started = performance.now();
      try {
        const counts = await step();
        recordStep(app.db, name, true, app.now());
        logStep(app, name, started, counts);
      } catch (error) {
        recordStep(app.db, name, false, app.now());
        logFailure(app, name, error);
        await alertFailure(app, name, error);
      }
    }
  } finally {
    finishLease(app.db, TICK_LEASE, holder, app.now());
  }
  return { ran: true };
}

/** A step's numbers on the log, so saturation shows: a push backlog that keeps growing, a step that takes longer. */
function logStep(app: AppContext, step: string, started: number, counts: unknown): void {
  const numbers =
    counts !== null && typeof counts === "object"
      ? Object.fromEntries(Object.entries(counts).filter((e): e is [string, number] => typeof e[1] === "number"))
      : undefined;
  app.log({
    at: app.now().toISOString(),
    method: "TICK",
    route: step,
    status: 200,
    ms: Math.round(performance.now() - started),
    ...(numbers === undefined || Object.keys(numbers).length === 0 ? {} : { counts: numbers }),
  });
}

/** Background work for the app API, every 30 seconds. `serve --no-ticker` skips it. Returns a function that stops it. */
export function startTicker(app: AppContext): () => void {
  const holder = `${process.pid}:${crypto.randomUUID()}`;
  app.tickerStartedAt = app.now();
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    runTickerPass(app, holder)
      .catch((error) => {
        logFailure(app, "pass", error);
        return alertFailure(app, "pass", error);
      })
      .finally(() => {
        running = false;
      });
  }, app.config.tunables.ticker.intervalSeconds * 1000);
  timer.unref();
  return () => clearInterval(timer);
}
