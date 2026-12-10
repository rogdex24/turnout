import type { AppContext } from "./context.js";

/** prestart.sh leaves this file next to the database after it restored it from the replica (`<db>.restored`). */
export const RESTORE_MARKER_SUFFIX = ".restored";

export interface RestoreReport {
  sessionsRevoked: number;
  photosCleared: number;
}

/**
 * Brings a database restored from a backup back in line with the world, once, before the server answers. The replica is older
 * than the lost file, and the files are not in it.
 *
 * - Every session is revoked, so every member signs in again. A session revoked after the restore point would otherwise be live
 *   again, and a refresh token rotated since would look like reuse.
 * - A profile whose photo file is gone loses the photo.
 *
 * What it cannot undo: an erasure, a ban or a lifted ban made after the restore point. Those live only in this database; see the
 * recovery drill in docs/technical/deploy.md.
 */
export async function afterRestore(app: AppContext): Promise<RestoreReport> {
  const { db } = app;
  const now = app.now();
  const at = now.toISOString();
  const present = new Set<string>();
  for (const entry of await app.store.list("photos/")) present.add(entry.key);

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

  return { sessionsRevoked, photosCleared };
}
