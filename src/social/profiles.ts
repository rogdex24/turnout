import type { Database } from "bun:sqlite";
import type { Gender, GroupPref } from "@turnout/contract/profile";

/** The personal row of a live member (`member_private`). An erased member has none. */
export interface ProfileRow {
  member_id: string;
  phone: string;
  first_name: string | null;
  gender: Gender | null;
  group_kind_pref: GroupPref;
  photo_key: string | null;
}

export function getProfile(db: Database, memberId: string): ProfileRow | null {
  return db.query("SELECT * FROM member_private WHERE member_id = ?").get(memberId) as ProfileRow | null;
}

/** Sets the first name, and gender and group type when given. An absent field keeps what is stored. */
export function updateProfile(db: Database, memberId: string, patch: { firstName: string; gender?: Gender; groupPref?: GroupPref }): void {
  db.query(
    "UPDATE member_private SET first_name = ?, gender = COALESCE(?, gender), group_kind_pref = COALESCE(?, group_kind_pref) WHERE member_id = ?",
  ).run(patch.firstName, patch.gender ?? null, patch.groupPref ?? null, memberId);
}

export type ReplacePhotoResult = { ok: true; old: string | null } | { ok: false; error: "gone" };

/**
 * Points the profile at a new, already stored photo. The check runs in the same write transaction: the upload took time, and in it
 * the account may have been erased. On a refusal nothing changes and the caller deletes the stored file. On success `old` is the
 * key it replaced, for the caller to delete.
 */
export function replacePhoto(db: Database, memberId: string, key: string): ReplacePhotoResult {
  return db
    .transaction((): ReplacePhotoResult => {
      const row = db
        .query("SELECT p.photo_key FROM member_private p JOIN member m ON m.id = p.member_id WHERE p.member_id = ? AND m.state = 'active'")
        .get(memberId) as { photo_key: string | null } | null;
      if (row === null) return { ok: false, error: "gone" };
      db.query("UPDATE member_private SET photo_key = ? WHERE member_id = ?").run(key, memberId);
      return { ok: true, old: row.photo_key };
    })
    .immediate();
}

/** Every photo key in use, for the sweep that deletes files no row points at. */
export function allPhotoKeys(db: Database): Set<string> {
  const rows = db.query("SELECT photo_key FROM member_private WHERE photo_key IS NOT NULL").all() as { photo_key: string }[];
  return new Set(rows.map((row) => row.photo_key));
}
