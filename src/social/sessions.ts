import type { Database } from "bun:sqlite";
import { addDays } from "./dates.js";

export interface SessionRow {
  id: string;
  member_id: string;
  refresh_hash: string;
  created_at: string;
  last_used_at: string;
  expires_at: string;
  revoked_at: string | null;
  replaced_by: string | null;
  replaced_at: string | null;
  used_at: string | null;
  chain_started_at: string | null;
}

/** When the sign-in that started this session's chain happened. A row from before the column counts from its own start. */
export const chainStart = (row: SessionRow): string => row.chain_started_at ?? row.created_at;

export function getSession(db: Database, id: string): SessionRow | null {
  return db.query("SELECT * FROM auth_session WHERE id = ?").get(id) as SessionRow | null;
}

export function getSessionByRefreshHash(db: Database, refreshHash: string): SessionRow | null {
  return db.query("SELECT * FROM auth_session WHERE refresh_hash = ?").get(refreshHash) as SessionRow | null;
}

export interface SessionInput {
  id: string;
  memberId: string;
  refreshHash: string;
  now: Date;
  refreshDays: number;
  /** Leave out for a new sign-in (the chain starts now). With it, the refresh token also ends `chainMaxDays` after it. */
  chain?: { startedAt: string; maxDays: number };
}

/** When a refresh token issued at `now` stops working: `refreshDays` on, but never past the end of its chain. */
export function sessionExpiry(input: Pick<SessionInput, "now" | "refreshDays" | "chain">): Date {
  const sliding = addDays(input.now, input.refreshDays);
  if (input.chain === undefined) return sliding;
  const end = addDays(new Date(input.chain.startedAt), input.chain.maxDays);
  return end < sliding ? end : sliding;
}

/** Opens a session. `expires_at` is the refresh token's expiry (`sessionExpiry`). */
export function insertSession(db: Database, input: SessionInput): SessionRow {
  const at = input.now.toISOString();
  db.query(
    "INSERT INTO auth_session (id, member_id, refresh_hash, created_at, last_used_at, expires_at, chain_started_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(input.id, input.memberId, input.refreshHash, at, at, sessionExpiry(input).toISOString(), input.chain?.startedAt ?? at);
  return getSession(db, input.id) as SessionRow;
}

/**
 * Exchanges one refresh token for the next in one step: the old row is marked rotated and revoked, the new row takes its place.
 * Returns false (and changes nothing) when the old row was already rotated or revoked, so two racing refreshes cannot both win.
 */
export function rotateSession(db: Database, input: SessionInput & { oldId: string }): boolean {
  return db.transaction(() => {
    const at = input.now.toISOString();
    const result = db
      .query(
        "UPDATE auth_session SET revoked_at = ?, replaced_at = ?, last_used_at = ? WHERE id = ? AND revoked_at IS NULL AND replaced_at IS NULL",
      )
      .run(at, at, at, input.oldId);
    if (result.changes === 0) return false;
    insertSession(db, input);
    db.query("UPDATE auth_session SET replaced_by = ? WHERE id = ?").run(input.id, input.oldId);
    // The device that registered under the old session now belongs to the new one, so a later sign-out still finds it.
    db.query("UPDATE device SET session_id = ? WHERE session_id = ?").run(input.id, input.oldId);
    return true;
  })();
}

/** The first accepted access token of a session. Written once, so every later request only reads. */
export function markSessionUsed(db: Database, id: string, now: Date): void {
  db.query("UPDATE auth_session SET used_at = ? WHERE id = ? AND used_at IS NULL").run(now.toISOString(), id);
}

/** Signs one device out. */
export function revokeSession(db: Database, id: string, now: Date): void {
  db.query("UPDATE auth_session SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(now.toISOString(), id);
}

/** Signs a member out everywhere, and no device of theirs gets a push any more. Returns how many sessions were still open. */
export function revokeAllSessions(db: Database, memberId: string, now: Date): number {
  db.query("DELETE FROM device WHERE member_id = ?").run(memberId);
  return db.query("UPDATE auth_session SET revoked_at = ? WHERE member_id = ? AND revoked_at IS NULL").run(now.toISOString(), memberId)
    .changes;
}
