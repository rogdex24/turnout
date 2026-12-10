import { reviewTicket } from "../social/tickets.js";
import type { AppContext } from "./context.js";

/** prestart.sh leaves this file next to the database after it restored it from the replica (`<db>.restored`). */
export const RESTORE_MARKER_SUFFIX = ".restored";

export interface RestoreReport {
  sessionsRevoked: number;
  photosCleared: number;
  ticketsReturned: number;
}

/**
 * Brings a database restored from a backup back in line with the world, once, before the server answers. The replica is older
 * than the lost file, and the files are not in it.
 *
 * - Every session is revoked, so every member signs in again. A session revoked after the restore point would otherwise be live
 *   again, and a refresh token rotated since would look like reuse.
 * - A profile whose photo file is gone loses the photo, which makes the member unmatchable until they add one again.
 * - A ticket still waiting for review whose file is gone is sent back as unreadable, so the member uploads it again (the usual
 *   rejected-ticket notice tells them).
 *
 * What it cannot undo: an erasure, a ban or a lifted ban made after the restore point. Those live only in this database; see the
 * recovery drill in docs/technical/deploy.md.
 */
export async function afterRestore(app: AppContext): Promise<RestoreReport> {
  const { db } = app;
  const now = app.now();
  const at = now.toISOString();
  const present = new Set<string>();
  for (const prefix of ["photos/", "tickets/"]) for (const entry of await app.store.list(prefix)) present.add(entry.key);

  const sessionsRevoked = db.query("UPDATE auth_session SET revoked_at = ? WHERE revoked_at IS NULL").run(at).changes;

  const photos = db.query("SELECT member_id, photo_key FROM profile WHERE photo_key IS NOT NULL").all() as {
    member_id: string;
    photo_key: string;
  }[];
  const clear = db.query("UPDATE profile SET photo_key = NULL, updated_at = ? WHERE member_id = ? AND photo_key = ?");
  let photosCleared = 0;
  db.transaction(() => {
    for (const p of photos) if (!present.has(p.photo_key)) photosCleared += clear.run(at, p.member_id, p.photo_key).changes;
  })();

  const pending = db.query("SELECT id, object_key FROM ticket_proof WHERE status = 'pending' AND object_key IS NOT NULL").all() as {
    id: string;
    object_key: string;
  }[];
  let ticketsReturned = 0;
  for (const ticket of pending) {
    if (present.has(ticket.object_key)) continue;
    const result = reviewTicket(
      db,
      { ticketId: ticket.id, decision: { kind: "reject", reason: "unreadable" }, reviewer: "restore", now },
      app.config.tunables,
    );
    if (result.ok) ticketsReturned += 1;
  }
  return { sessionsRevoked, photosCleared, ticketsReturned };
}
