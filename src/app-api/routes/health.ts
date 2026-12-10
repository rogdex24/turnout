import { leaseStatus, stepStatuses, TRANSITION_STEP } from "../../social/tick.js";
import type { AppContext, Route } from "../context.js";
import { AppError } from "../errors.js";
import { ok } from "../http.js";

/**
 * Whether the process can serve: the database takes a write lock (checked at most every 5 seconds), and, in a process that runs
 * the ticker, the step that moves plans and groups on the clock has succeeded within `healthStaleSeconds` (counted from the
 * ticker's start when it has not yet). The answer holds the age of the last pass in seconds (null before the first one) and the
 * age of each step's last success and failure, so a monitor can see a ticker that has stopped or a step that keeps failing.
 */
/** The write-lock check is not repeated for every poll: a monitor and a load balancer together would otherwise take the lock all day. */
const WRITE_CHECK_MS = 5000;
const writeChecks = new WeakMap<AppContext, { at: number; writable: boolean }>();

function databaseWritable(app: AppContext, now: Date): boolean {
  const last = writeChecks.get(app);
  if (last !== undefined && now.getTime() - last.at >= 0 && now.getTime() - last.at < WRITE_CHECK_MS) return last.writable;
  let writable = true;
  try {
    app.db.transaction(() => {}).immediate();
  } catch {
    writable = false;
  }
  writeChecks.set(app, { at: now.getTime(), writable });
  return writable;
}

export const healthRoutes: Route[] = [
  {
    method: "GET",
    pattern: "/health",
    auth: "none",
    handler: ({ app, now }) => {
      if (!databaseWritable(app, now)) throw new AppError(503, "server_error", "the database is not writable");
      const lease = leaseStatus(app.db);
      const age = (at: string | null) => (at === null ? null : Math.max(0, Math.round((now.getTime() - Date.parse(at)) / 1000)));
      const steps = stepStatuses(app.db);
      const started = app.tickerStartedAt;
      if (started !== undefined) {
        const okAt = steps.find((s) => s.step === TRANSITION_STEP)?.okAt ?? null;
        const since = Math.max(started.getTime(), okAt === null ? 0 : Date.parse(okAt));
        if (now.getTime() - since > app.config.tunables.ticker.healthStaleSeconds * 1000) {
          throw new AppError(503, "server_error", "the ticker has not moved plans on lately");
        }
      }
      return ok({
        status: "ok",
        ticker: {
          lastTickAgeSeconds: age(lease?.lastTickAt ?? null),
          steps: Object.fromEntries(steps.map((s) => [s.step, { okAgeSeconds: age(s.okAt), failedAgeSeconds: age(s.failedAt) }])),
        },
      });
    },
  },
];
