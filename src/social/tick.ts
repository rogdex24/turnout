import type { Database } from "bun:sqlite";
import { addMinutes } from "./dates.js";

/** The ticker's lease and step bookkeeping. The passes themselves are in `src/app-api/ticker.ts`. */

export const TICK_LEASE = "ticker";

export interface LeaseStatus {
  holder: string;
  expiresAt: string;
  lastTickAt: string | null;
}

/** Takes the ticker lease, or renews it for the same holder. False when another process holds it and it has not run out. */
export function acquireLease(db: Database, name: string, holder: string, now: Date, leaseSeconds: number): boolean {
  const changed = db
    .query(
      `INSERT INTO scheduler_lease (name, holder, expires_at) VALUES (?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at
       WHERE scheduler_lease.holder = excluded.holder OR scheduler_lease.expires_at <= ?`,
    )
    .run(name, holder, addMinutes(now, leaseSeconds / 60).toISOString(), now.toISOString()).changes;
  return changed === 1;
}

/** Notes that a pass finished, and gives the lease up so the next process to look can take it at once. */
export function finishLease(db: Database, name: string, holder: string, now: Date): void {
  db.query("UPDATE scheduler_lease SET last_tick_at = ?, expires_at = ? WHERE name = ? AND holder = ?").run(
    now.toISOString(),
    now.toISOString(),
    name,
    holder,
  );
}

export function leaseStatus(db: Database, name: string = TICK_LEASE): LeaseStatus | null {
  const row = db
    .query("SELECT holder, expires_at AS expiresAt, last_tick_at AS lastTickAt FROM scheduler_lease WHERE name = ?")
    .get(name) as LeaseStatus | null;
  return row;
}

/** The ticker step health watches: it runs last on every pass and catches its own failures, so health fails only when passes stop. */
export const HEALTH_STEP = "housekeeping";

/** Notes that a ticker step succeeded or failed at `now`. */
export function recordStep(db: Database, step: string, ok: boolean, now: Date): void {
  const at = now.toISOString();
  db.query(
    `INSERT INTO ticker_step (step, ok_at, failed_at) VALUES (?, ?, ?)
     ON CONFLICT(step) DO UPDATE SET ok_at = COALESCE(excluded.ok_at, ok_at), failed_at = COALESCE(excluded.failed_at, failed_at)`,
  ).run(step, ok ? at : null, ok ? null : at);
}

export interface StepStatus {
  step: string;
  okAt: string | null;
  failedAt: string | null;
}

export function stepStatuses(db: Database): StepStatus[] {
  return db.query("SELECT step, ok_at AS okAt, failed_at AS failedAt FROM ticker_step ORDER BY step").all() as StepStatus[];
}
