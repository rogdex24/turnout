import {
  consentRequestSchema,
  deleteAccountRequestSchema,
  deleteCodeRequestSchema,
  MAX_PHOTO_BYTES,
  type MeResponse,
} from "@turnout/contract/app/me";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import { canChooseWomenOnly, profilePatchSchema } from "@turnout/contract/profile";
import { eraseMember } from "../../social/deletion.js";
import { latestConsent, type MemberRow, recordConsent } from "../../social/members.js";
import { phoneLast4 } from "../../social/model/phone.js";
import { getProfile, replacePhoto, updateProfile } from "../../social/profiles.js";
import { ulid } from "../../utils/ulid.js";
import { authed } from "../auth.js";
import type { AppContext, Route } from "../context.js";
import { AppError, notFound } from "../errors.js";
import { ok, parseBody, parseEmptyBody, readBytes } from "../http.js";
import { confirmDeleteCode, requestDeleteCode } from "../otp.js";
import { fileLink } from "../presenters.js";
import { enforce } from "../rateLimit.js";
import { reencodePhoto, sniffImage } from "../upload.js";

/** Everything the app shows about the signed-in member. */
export function buildMe(app: AppContext, member: MemberRow, now: Date): MeResponse {
  const profile = getProfile(app.db, member.id);
  const consent = latestConsent(app.db, member.id);
  return {
    status: member.state as MeResponse["status"],
    phoneLast4: member.phone === null ? "" : phoneLast4(member.phone),
    profile: {
      firstName: profile?.first_name ?? null,
      gender: profile?.gender ?? null,
      groupPref: profile?.group_kind_pref ?? "open",
      photo: profile?.photo_key ? fileLink(app, profile.photo_key, now) : null,
    },
    // Parked go-together fields the contract still requires: no handle is taken and nobody is matched.
    handle: { state: "missing", kind: null, handle: null, rejectReason: null },
    matchable: { ok: false, missing: [] },
    consent: { noticeVersion: consent?.notice_version ?? null, current: consent?.notice_version === NOTICE_VERSION },
  };
}

export const meRoutes: Route[] = [
  {
    method: "GET",
    pattern: "/me",
    auth: "member",
    handler: (context) => ok(buildMe(context.app, authed(context).member, context.now)),
  },
  {
    method: "PATCH",
    pattern: "/me/profile",
    auth: "member",
    handler: async (context) => {
      const { app, now } = context;
      const patch = await parseBody(context.request, profilePatchSchema);
      const { member: row } = authed(context);
      // `groupPref` sent without `gender` is checked against the stored gender, so the rule holds either way.
      const gender = patch.gender ?? getProfile(app.db, row.id)?.gender ?? null;
      if (patch.groupPref === "women_only" && (gender === null || !canChooseWomenOnly(gender))) {
        throw new AppError(400, "women_only", "women-only groups are for women and non-binary people");
      }
      updateProfile(app.db, row.id, patch);
      return ok(buildMe(app, row, now));
    },
  },
  {
    method: "PUT",
    pattern: "/me/photo",
    auth: "member",
    handler: async (context) => {
      const { app, now } = context;
      const bytes = await readBytes(context.request, MAX_PHOTO_BYTES, "file_too_large");
      if (sniffImage(bytes) === null) throw new AppError(400, "unsupported_type", "send a JPEG, PNG or HEIC picture");
      const { member: row } = authed(context);
      enforce(app.db, app.config.otpPepper, "photo:upload", row.id, app.config.tunables.rate.photoUploadPerMemberDay, now);
      const jpeg = await reencodePhoto(bytes, app.config.tunables.photoMaxPixels);
      // The key says nothing about whose photo it is, so a link to it never carries a member id.
      const key = `photos/${ulid(now).toLowerCase()}.jpg`;
      await app.store.put(key, jpeg, "image/jpeg");
      let replaced: ReturnType<typeof replacePhoto>;
      try {
        replaced = replacePhoto(app.db, authed(context).member.id, key);
      } catch (error) {
        await app.store.delete(key).catch(() => {});
        throw error;
      }
      if (!replaced.ok) {
        await app.store.delete(key).catch(() => {});
        throw notFound();
      }
      if (replaced.old !== null && replaced.old !== key) await app.store.delete(replaced.old).catch(() => {});
      return ok({ photo: fileLink(app, key, now) });
    },
  },
  {
    method: "GET",
    pattern: "/me/photo",
    auth: "member",
    handler: (context) => {
      const { app, now } = context;
      const key = getProfile(app.db, authed(context).member.id)?.photo_key;
      if (!key) throw notFound();
      return ok({ photo: fileLink(app, key, now) });
    },
  },
  {
    method: "POST",
    pattern: "/me/consent",
    auth: "member",
    handler: async (context) => {
      const { noticeVersion } = await parseBody(context.request, consentRequestSchema);
      if (noticeVersion !== NOTICE_VERSION)
        throw new AppError(400, "unknown_notice_version", "the privacy notice has been updated, reload the app");
      const given = recordConsent(context.app.db, authed(context).member.id, noticeVersion, context.now);
      return ok({ noticeVersion: given.notice_version, givenAt: given.given_at });
    },
  },
  {
    method: "POST",
    pattern: "/me/delete-code",
    auth: "member",
    allowSuspended: true,
    handler: async (context) => {
      await parseEmptyBody(context.request, deleteCodeRequestSchema);
      const { member: row } = authed(context);
      if (row.phone === null) throw notFound();
      return ok(await requestDeleteCode(context.app, row.phone, context.ip, context.now));
    },
  },
  {
    method: "DELETE",
    pattern: "/me",
    auth: "member",
    allowSuspended: true,
    handler: async (context) => {
      const { app, now } = context;
      const input = await parseBody(context.request, deleteAccountRequestSchema);
      const { member: row } = authed(context);
      if (row.phone === null) throw notFound();
      await confirmDeleteCode(app, input, row.phone, now);
      const erased = eraseMember(app.db, authed(context).member.id, { kind: "self" }, now);
      if (!erased.ok) throw notFound();
      await deleteFiles(app, erased.fileKeys);
      return new Response(null, { status: 204, headers: { "cache-control": "private, no-store" } });
    },
  },
];

/** Removes the files an erased account pointed at. A failure is left for the nightly sweep, which deletes any file no row points at. */
export async function deleteFiles(app: AppContext, keys: string[]): Promise<void> {
  for (const key of keys) await app.store.delete(key).catch(() => {});
}
