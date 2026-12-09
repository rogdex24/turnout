import type { Database } from "bun:sqlite";
import type { Gender, GroupPref } from "@turnout/contract/profile";
import { isInLockedGroup, resetApprovedHandle } from "./handles.js";

export interface ProfileRow {
  member_id: string;
  first_name: string | null;
  gender: Gender | null;
  group_pref: GroupPref;
  photo_key: string | null;
  created_at: string;
  updated_at: string;
}

export function getProfile(db: Database, memberId: string): ProfileRow | null {
  return db.query("SELECT * FROM profile WHERE member_id = ?").get(memberId) as ProfileRow | null;
}

export function updateProfile(
  db: Database,
  memberId: string,
  patch: { firstName: string; gender: Gender; groupPref: GroupPref },
  now: Date,
): void {
  db.query("UPDATE profile SET first_name = ?, gender = ?, group_pref = ?, updated_at = ? WHERE member_id = ?").run(
    patch.firstName,
    patch.gender,
    patch.groupPref,
    now.toISOString(),
    memberId,
  );
}

export type ReplacePhotoResult = { ok: true; old: string | null } | { ok: false; error: "locked" | "gone" };

/**
 * Points the profile at a new, already stored photo, and sends an approved handle back to review (a new face needs a new look).
 * The checks run in the same write transaction: the upload took time, and in it a group may have confirmed (its members have seen
 * this face) or the account may have been erased. On a refusal nothing changes and the caller deletes the stored file. On success
 * `old` is the key it replaced, for the caller to delete.
 */
export function replacePhoto(db: Database, memberId: string, key: string, now: Date): ReplacePhotoResult {
  return db
    .transaction((): ReplacePhotoResult => {
      const row = db
        .query("SELECT p.photo_key FROM profile p JOIN member m ON m.id = p.member_id WHERE p.member_id = ? AND m.status = 'active'")
        .get(memberId) as { photo_key: string | null } | null;
      if (row === null) return { ok: false, error: "gone" };
      if (isInLockedGroup(db, memberId)) return { ok: false, error: "locked" };
      db.query("UPDATE profile SET photo_key = ?, updated_at = ? WHERE member_id = ?").run(key, now.toISOString(), memberId);
      resetApprovedHandle(db, memberId, now);
      return { ok: true, old: row.photo_key };
    })
    .immediate();
}

/** Every photo key in use, for the sweep that deletes files no row points at. */
export function allPhotoKeys(db: Database): Set<string> {
  const rows = db.query("SELECT photo_key FROM profile WHERE photo_key IS NOT NULL").all() as { photo_key: string }[];
  return new Set(rows.map((row) => row.photo_key));
}
