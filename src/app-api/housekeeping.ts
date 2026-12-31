import type { Database } from "bun:sqlite";
import { deleteUnusedSent } from "../ingestion/posts.js";
import { staleSources } from "../ingestion/sync.js";
import { addDays } from "../social/dates.js";
import { purgeErasedConsent } from "../social/deletion.js";
import { allPhotoKeys } from "../social/profiles.js";
import { deletePastSalts } from "../social/stats.js";
import { withTimeout } from "../utils/http.js";
import { sweepOrphans } from "../utils/objectStore.js";
import { DAY_MS } from "../utils/time.js";
import { checkOtpSpend, OTP_SENDS_KEY } from "./alerts.js";
import type { AppContext } from "./context.js";
import { describeFailure, failedAt, sqliteCode } from "./http.js";
import { windowFor } from "./rateLimit.js";

/** The send counters stay about two months so the spend alert can add up a whole month. */
const SEND_COUNTER_DAYS = 62;
const SWEEP_MARKER_KEY = "sweep:files";
/** The only prefixes the sweep looks at. */
// "tickets/" stays swept so the go-together ticket files left in a store are deleted, now that no row points at them.
const SWEPT_PREFIXES = ["photos/", "tickets/"] as const;

/** Every file key a row points at. */
function referencedFileKeys(db: Database): Set<string> {
  return allPhotoKeys(db);
}

/** The audit trail of operator actions is kept a year. */
const OPERATOR_ACTION_DAYS = 365;
/** A sent alert only has to outlast its hourly throttle. */
const ALERT_SENT_DAYS = 30;
/** A year, so one season can be compared with the next. The privacy notice says so. */
const SEARCH_LOG_DAYS = 365;
/** What a host sent from the website and we did not add. The privacy notice says so. */
const SENT_POST_DAYS = 60;

/** Rows that have done their job: old challenges, sessions long past their use, and counters whose window is over. */
export function sweepRows(db: Database, now: Date, revokedRetentionDays: number, noticeRetentionDays = 30): void {
  const epoch = Math.floor(now.getTime() / 1000);
  db.query("DELETE FROM otp_challenge WHERE expires_at < ?").run(addDays(now, -1).toISOString());
  const cutoff = addDays(now, -revokedRetentionDays).toISOString();
  db.query("DELETE FROM auth_session WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)").run(cutoff, cutoff);
  db.query("DELETE FROM rate_bucket WHERE bucket_key != ? AND window_start + window_seconds <= ?").run(OTP_SENDS_KEY, epoch);
  db.query("DELETE FROM rate_bucket WHERE bucket_key = ? AND window_start < ?").run(
    OTP_SENDS_KEY,
    epoch - SEND_COUNTER_DAYS * 24 * 60 * 60,
  );
  const noticeCutoff = addDays(now, -noticeRetentionDays).toISOString();
  db.transaction(() => {
    db.query("DELETE FROM push_delivery WHERE created_at < ?").run(noticeCutoff);
    db.query("DELETE FROM push_delivery WHERE notice_id IN (SELECT id FROM notice WHERE created_at < ?)").run(noticeCutoff);
    db.query("DELETE FROM notice WHERE created_at < ?").run(noticeCutoff);
  })();
  db.query("DELETE FROM alert_sent WHERE sent_at < ?").run(addDays(now, -ALERT_SENT_DAYS).toISOString());
  db.query("DELETE FROM operator_action WHERE created_at < ?").run(addDays(now, -OPERATOR_ACTION_DAYS).toISOString());
  db.query("DELETE FROM search_log WHERE at < ?").run(addDays(now, -SEARCH_LOG_DAYS).toISOString());
  deleteUnusedSent(db, addDays(now, -SENT_POST_DAYS).toISOString());
}

/**
 * Once an IST day: delete stored files no row points at. Returns the keys removed (empty when it already ran today). The day is
 * marked done only after the pass finishes, so a pass that fails (the store is down, or does not answer) is tried again on the next tick.
 */
export async function sweepFiles(app: AppContext, now: Date): Promise<string[]> {
  const day = windowFor("ist_day", now);
  const done = app.db.query("SELECT 1 FROM rate_bucket WHERE bucket_key = ? AND window_start = ?").get(SWEEP_MARKER_KEY, day.start);
  if (done !== null) return [];
  const removed = await withTimeout(
    sweepOrphans(app.store, referencedFileKeys(app.db), now, SWEPT_PREFIXES),
    app.config.tunables.ticker.networkTimeoutSeconds * 1000,
  );
  app.db
    .query("INSERT OR IGNORE INTO rate_bucket (bucket_key, window_start, window_seconds, count) VALUES (?, ?, ?, 1)")
    .run(SWEEP_MARKER_KEY, day.start, day.seconds);
  return removed;
}

/**
 * Tells the operator, once a day for each, that a source has had no good sync lately. The site looks fine meanwhile: it keeps the events it
 * has, and each day has fewer.
 */
export async function checkSources(app: AppContext, now: Date): Promise<void> {
  for (const { source, hours } of staleSources(app.db, now))
    await app.alerts.deliver(`source_stale ${source}`, `no good sync of ${source} for ${hours} hours; its events are getting old`, DAY_MS);
}

/** One round of upkeep, run by the ticker. Each step is independent: one failing does not stop the others. */
export async function housekeeping(app: AppContext): Promise<void> {
  const now = app.now();
  const steps: (() => unknown)[] = [
    () => sweepRows(app.db, now, app.config.tunables.session.revokedRetentionDays, app.config.tunables.noticeRetentionDays),
    () => purgeErasedConsent(app.db, now),
    // On its own, so no other step can keep it from running: the privacy notice promises it.
    () => deletePastSalts(app.db, now),
    () => checkOtpSpend(app.db, now, app.alerts, app.config.tunables),
    () => checkSources(app, now),
    () => sweepFiles(app, now),
  ];
  for (const step of steps) {
    try {
      await step();
    } catch (error) {
      const name = error instanceof Error ? error.name : "unknown";
      app.log({
        at: now.toISOString(),
        method: "TICK",
        route: "housekeeping",
        status: 500,
        ms: 0,
        error: name,
        code: sqliteCode(error),
        where: failedAt(error),
      });
      await app.alerts.notify("ticker_step housekeeping", `a housekeeping step failed with ${describeFailure(name, sqliteCode(error))}`);
    }
  }
}
