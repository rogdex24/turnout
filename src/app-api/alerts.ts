import type { Database } from "bun:sqlite";
import type { Tunables } from "../social/model/tunables.js";
import type { Clock } from "../utils/clock.js";
import type { FetchLike } from "../utils/http.js";
import { istCalendarDate } from "../utils/time.js";

/** Tells the operator something needs a person. The text never holds a phone number, a code or a name. */
export interface Alerts {
  /** Sends in the background and resolves at once, so a request that raises an alert is never held up by the webhook. */
  notify(kind: string, text: string): Promise<void>;
  /**
   * Waits for the webhook and throws when it did not take the alert (an error status, a timeout), so the caller can try again. `repeatMs` is
   * how long the same kind then stays quiet, an hour when left out.
   */
  deliver(kind: string, text: string, repeatMs?: number): Promise<void>;
}

/** Unless the caller asks for longer, a kind of alert is sent at most once an hour, so a loop of failures is one message. */
const REPEAT_MS = 60 * 60 * 1000;

/** The `alert_sent` rows the throttle keeps, apart from the once-only markers the ticker writes. The 30-day sweep removes both. */
const THROTTLE_PREFIX = "throttle:";

/** How long the webhook gets to answer before the alert goes to the log instead. */
export const ALERT_TIMEOUT_MS = 5000;

export interface AlertOptions {
  /** Holds when each kind was last sent (`alert_sent`, key `throttle:<kind>`), so the hourly limit survives a restart. */
  db: Database;
  now: Clock;
  fetch: FetchLike;
  /** An https webhook that takes `{ "text": "..." }` (Slack-style). Without one the alert goes to the process log. */
  webhookUrl: string | null;
  /** Where a message goes when there is no webhook, or the webhook fails. */
  write?: (line: string) => void;
  timeoutMs?: number;
}

/**
 * `notify` never waits for the webhook: it records the alert and sends it in the background, so a slow or dead webhook cannot hold
 * up the request that raised it. `deliver` waits and throws on a failed send; a kind counts as sent for the hour only once the
 * webhook took it, so a retry is not swallowed. `idle` resolves once every background send has finished (tests and a clean
 * shutdown use it).
 */
export function createAlerts({
  db,
  now,
  fetch,
  webhookUrl,
  write = (line) => console.error(line),
  timeoutMs = ALERT_TIMEOUT_MS,
}: AlertOptions): Alerts & { idle(): Promise<void> } {
  // Only used when the database cannot be written (it is the thing that failed), so a broken database is still one alert an hour.
  const fallback = new Map<string, number>();
  const pending = new Set<Promise<void>>();
  const throttleKey = (kind: string) => `${THROTTLE_PREFIX}${kind}`;

  /**
   * Counts `kind` as sent at `at` and returns true, unless it was sent less than an hour before. One statement, so two processes
   * (or a burst in one) cannot both claim the same hour. ISO times of the same length compare as text in time order.
   */
  function claim(kind: string, at: number): boolean {
    try {
      const result = db
        .query(
          "INSERT INTO alert_sent (alert_key, sent_at) VALUES (?, ?) ON CONFLICT (alert_key) DO UPDATE SET sent_at = excluded.sent_at WHERE alert_sent.sent_at <= ?",
        )
        .run(throttleKey(kind), new Date(at).toISOString(), new Date(at - REPEAT_MS).toISOString());
      return result.changes > 0;
    } catch {
      const last = fallback.get(kind);
      if (last !== undefined && at - last < REPEAT_MS) return false;
      fallback.set(kind, at);
      return true;
    }
  }

  /** True when `kind` was not sent in the `repeatMs` before `at`. Reads only. */
  function due(kind: string, at: number, repeatMs: number): boolean {
    try {
      const row = db.query("SELECT sent_at FROM alert_sent WHERE alert_key = ?").get(throttleKey(kind)) as { sent_at: string } | null;
      return row === null || at - Date.parse(row.sent_at) >= repeatMs;
    } catch {
      const last = fallback.get(kind);
      return last === undefined || at - last >= repeatMs;
    }
  }

  /** Throws when the webhook did not take the message; the message then goes to the log. */
  async function post(url: string, message: string): Promise<void> {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: message }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      write(`${message} (the alert webhook could not be reached)`);
      throw error;
    }
    if (!response.ok) {
      write(`${message} (the alert webhook answered ${response.status})`);
      throw new Error(`the alert webhook answered ${response.status}`);
    }
  }

  async function deliver(kind: string, text: string, repeatMs = REPEAT_MS): Promise<void> {
    const at = now().getTime();
    if (!due(kind, at, repeatMs)) return;
    const message = `[turnout alert] ${kind}: ${text}`;
    if (webhookUrl !== null) await post(webhookUrl, message);
    else write(message);
    claim(kind, at);
  }

  return {
    deliver,
    async notify(kind, text) {
      // Counted at once, so a burst of the same kind while the first is on the way is still one message.
      if (!claim(kind, now().getTime())) return;
      const message = `[turnout alert] ${kind}: ${text}`;
      if (webhookUrl === null) {
        write(message);
        return;
      }
      const sending = post(webhookUrl, message)
        .catch(() => {})
        .finally(() => pending.delete(sending));
      pending.add(sending);
    },
    async idle() {
      while (pending.size > 0) await Promise.all([...pending]);
    },
  };
}

/** An alert collector for tests. */
export function recordingAlerts(): Alerts & { sent: { kind: string; text: string }[] } {
  const sent: { kind: string; text: string }[] = [];
  return {
    sent,
    async notify(kind, text) {
      sent.push({ kind, text });
    },
    async deliver(kind, text) {
      sent.push({ kind, text });
    },
  };
}

/** The first and last second of the IST month holding `now`, as epoch seconds, and a label like `2026-10`. */
function istMonth(now: Date): { label: string; startSeconds: number; endSeconds: number } {
  const label = istCalendarDate(now).slice(0, 7);
  const [year, month] = label.split("-").map(Number) as [number, number];
  const start = Date.parse(`${label}-01T00:00:00+05:30`);
  const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
  return { label, startSeconds: start / 1000, endSeconds: Date.parse(`${next}-01T00:00:00+05:30`) / 1000 };
}

/** The key the day-by-day count of code messages sent is kept under. It names no person, so it is not hashed. */
export const OTP_SENDS_KEY = "otp:sends";

/** Messages sent so far this IST month (the sum of the day counters). */
export function otpSendsThisMonth(db: Database, now: Date): number {
  const { startSeconds, endSeconds } = istMonth(now);
  const row = db
    .query("SELECT COALESCE(SUM(count), 0) AS total FROM rate_bucket WHERE bucket_key = ? AND window_start >= ? AND window_start < ?")
    .get(OTP_SENDS_KEY, startSeconds, endSeconds) as { total: number };
  return row.total;
}

/**
 * Alerts once for each spend level (500, 1,000 and 1,500 INR a month by default) the month's WhatsApp messages have reached.
 * A marker row per month and level makes it once, even across restarts. The ticker calls this.
 */
export async function checkOtpSpend(db: Database, now: Date, alerts: Alerts, t: Tunables): Promise<number[]> {
  const spend = otpSendsThisMonth(db, now) * t.otp.priceInr;
  const { label, startSeconds, endSeconds } = istMonth(now);
  const crossed: number[] = [];
  for (const level of t.otp.spendAlertsInr) {
    if (spend < level) continue;
    const marker = db
      .query("INSERT OR IGNORE INTO rate_bucket (bucket_key, window_start, window_seconds, count) VALUES (?, ?, ?, 1)")
      .run(`alert:spend:${label}:${level}`, startSeconds, endSeconds - startSeconds);
    if (marker.changes === 0) continue;
    try {
      await alerts.deliver(
        `otp_spend_${level}`,
        `WhatsApp sign-in codes have cost about ${Math.round(spend)} INR this month (alert level ${level} INR).`,
      );
    } catch (error) {
      // Not sent: drop the marker so the next pass tries again.
      db.query("DELETE FROM rate_bucket WHERE bucket_key = ? AND window_start = ?").run(`alert:spend:${label}:${level}`, startSeconds);
      throw error;
    }
    crossed.push(level);
  }
  return crossed;
}
