import { createHmac, timingSafeEqual } from "node:crypto";
import type { OtpChallengeResponse, OtpDeliveryStatus, OtpRequest, OtpVerifyRequest, TokenPair } from "@turnout/contract/app/auth";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import { banReason, isPhoneRefused } from "../social/bans.js";
import { addMinutes } from "../social/dates.js";
import { createMember, getMemberByPhone, recordConsent } from "../social/members.js";
import { normalizePhone } from "../social/model/phone.js";
import type { RateRule } from "../social/model/tunables.js";
import {
  type ChallengeRow,
  getChallenge,
  getChallengeByWamid,
  insertChallenge,
  latestOpenChallenge,
  recordSendFailed,
  recordSent,
  voidOpenChallenges,
} from "../social/otpChallenges.js";
import { revokeAllSessions } from "../social/sessions.js";
import { ulid } from "../utils/ulid.js";
import { OTP_SENDS_KEY } from "./alerts.js";
import type { AppContext } from "./context.js";
import type { AppConfig } from "./env.js";
import { AppError } from "./errors.js";
import { retryAfter } from "./http.js";
import {
  addUse,
  blockPhone,
  consumeAll,
  isMarked,
  isPhoneBlocked,
  type LimitEntry,
  markOnce,
  rateKey,
  usedNow,
  windowFor,
} from "./rateLimit.js";
import { startSession, tokenPair } from "./sessions.js";

/** The answer for every refusal that must not tell the caller why (a banned number, a recent "I did not ask for this"). */
const unavailable = (): AppError => new AppError(403, "sign_in_unavailable", "sign in is not available for this number right now");

const invalidCode = (): AppError => new AppError(400, "invalid_code", "that code is not right, or it has expired");

/** The phone as the challenge table keeps it: a keyed hash, never the number. */
export function phoneHash(config: AppConfig, e164: string): string {
  return createHmac("sha256", config.otpPepper).update(`phone:${e164}`).digest("hex");
}

/** HMAC(OTP_PEPPER, challengeId + code). */
export function codeHmac(config: AppConfig, challengeId: string, code: string): string {
  return createHmac("sha256", config.otpPepper).update(`${challengeId}${code}`).digest("hex");
}

/** A 6 digit code from the system's random source. Values past the last whole multiple of 10^6 are thrown away so no digit is likelier. */
export function generateCode(digits = 6): string {
  const modulus = 10 ** digits;
  const limit = Math.floor(2 ** 32 / modulus) * modulus;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    const value = buffer[0] as number;
    if (value < limit) return String(value % modulus).padStart(digits, "0");
  }
}

/** Every send attempt of the IST day, delivered or not. The delivered ones are counted under `OTP_SENDS_KEY`. */
const OTP_ATTEMPTS_KEY = "otp:attempts";

/** The store-review login is set, this is its number, and its end date has not passed. */
function isReviewer(config: AppConfig, e164: string, now: Date): boolean {
  return config.reviewer !== null && config.reviewer.phone === e164 && now.getTime() < config.reviewer.until.getTime();
}

/**
 * Asks for a sign-in code. A number on the ban list (refusing reasons), one under the 24 hour "I did not ask" block, and the review
 * number past its end date get the same answer as anyone, under the same limits, but no message is sent and the challenge can never
 * be verified: the answer does not tell which numbers are refused. Then the per phone limits, the per address limits and the caps
 * say 429 or 503 with `Retry-After`.
 */
export async function requestOtp(app: AppContext, input: OtpRequest, ip: string, now: Date): Promise<OtpChallengeResponse> {
  const { config, db } = app;
  const e164 = normalizePhone(input.phone, config.phoneAllowlist);
  if (e164 === null) throw new AppError(400, "bad_phone", "enter a mobile number with its country code");
  const silent =
    isPhoneRefused(db, config.banPepper, e164) ||
    isPhoneBlocked(db, config.otpPepper, e164, now) ||
    (config.reviewer?.phone === e164 && !isReviewer(config, e164, now));
  return issueCode(app, e164, "sign_in", ip, now, silent);
}

/**
 * Asks for the code that confirms deleting the signed-in member's own account. It goes to the member's own number, under the same
 * limits, cap, cooldown and reviewer rule as a sign-in code, and lives `deleteCodeExpiresMinutes`. A number the owner reported with
 * "I did not request this code" gets none, so a stolen session cannot delete the account.
 */
export async function requestDeleteCode(app: AppContext, e164: string, ip: string, now: Date): Promise<OtpChallengeResponse> {
  if (isPhoneBlocked(app.db, app.config.otpPepper, e164, now)) throw unavailable();
  return issueCode(app, e164, "delete_account", ip, now, false);
}

/**
 * Makes a challenge and sends its code. One number has one code in flight: the same request again inside the cooldown is a retry
 * whose answer was lost, and gets the challenge already made with nothing sent or counted; a request for the other purpose waits, and
 * so does one from another address, because whoever holds the challenge's id can use up its tries.
 * Nothing is counted unless every limit has room. The earlier code stays good until the new one is out, so a failed send leaves
 * the person with the code they have. The daily send cap counts delivered codes and those on their way; failed attempts have their own wider cap.
 */
async function issueCode(
  app: AppContext,
  e164: string,
  purpose: ChallengeRow["purpose"],
  ip: string,
  now: Date,
  silent: boolean,
): Promise<OtpChallengeResponse> {
  const { config, db } = app;
  const otp = config.tunables.otp;
  const hash = phoneHash(config, e164);
  const reviewer = !silent && isReviewer(config, e164, now);

  const askerKey = (challengeId: string) => rateKey(config.otpPepper, "otp:asker", `${challengeId}|${ip}`);

  const open = latestOpenChallenge(db, hash);
  if (open !== null) {
    const waitMs = new Date(open.created_at).getTime() + otp.resendCooldownSeconds * 1000 - now.getTime();
    if (waitMs > 0) {
      if (open.purpose === purpose && isMarked(db, askerKey(open.id), now)) return { challengeId: open.id, expiresAt: open.expires_at };
      throw new AppError(429, "rate_limited", "too many tries, wait a little and try again", retryAfter(Math.ceil(waitMs / 1000)));
    }
  }

  const rate = config.tunables.rate;
  const sendRule: RateRule = { limit: otp.dailyCap, window: "ist_day" };
  const entries: LimitEntry[] = [];
  // The store-review number skips the per phone limits and the caps (a reviewer must always get in) but not the address limits.
  if (!reviewer) {
    entries.push({ name: "phone", key: rateKey(config.otpPepper, "otp:phone:short", `${e164}|${ip}`), rule: rate.otpPerPhoneShort });
    entries.push({ name: "phone", key: rateKey(config.otpPepper, "otp:phone:day", `${e164}|${ip}`), rule: rate.otpPerPhoneDay });
    entries.push({ name: "phone", key: rateKey(config.otpPepper, "otp:phone:all", e164), rule: rate.otpPerPhoneAllDay });
  }
  entries.push({ name: "ip", key: rateKey(config.otpPepper, "otp:ip:minute", ip), rule: rate.otpPerIpMinute });
  entries.push({ name: "ip", key: rateKey(config.otpPepper, "otp:ip:day", ip), rule: rate.otpPerIpDay });
  if (!reviewer)
    entries.push({ name: "attempts", key: OTP_ATTEMPTS_KEY, rule: { limit: otp.dailyCap * otp.attemptCapFactor, window: "ist_day" } });

  const capUsed = !reviewer && usedNow(db, OTP_SENDS_KEY, sendRule, now) + app.codesInFlight >= sendRule.limit;
  const day = windowFor("ist_day", now);
  const limited = capUsed
    ? { ok: false as const, name: "cap", retryAfterSeconds: Math.max(1, day.start + day.seconds - Math.floor(now.getTime() / 1000)) }
    : consumeAll(db, entries, now);
  if (!limited.ok) {
    if (limited.name === "cap" || limited.name === "attempts") {
      await app.alerts.notify(
        "otp_daily_cap",
        limited.name === "cap"
          ? `The daily cap of ${otp.dailyCap} sign-in codes is used up; sign-in is paused until the IST day ends.`
          : `Sign-in code sends failed ${otp.dailyCap * otp.attemptCapFactor} times today; sign-in is paused until the IST day ends.`,
      );
      throw new AppError(503, "otp_cap_reached", "sign in is paused for today, try again tomorrow", retryAfter(limited.retryAfterSeconds));
    }
    throw new AppError(429, "rate_limited", "too many tries, wait a little and try again", retryAfter(limited.retryAfterSeconds));
  }

  const id = ulid(now);
  // A silent challenge's code is a random value no six digits can match, so it can never be verified.
  const code = reviewer && config.reviewer !== null ? config.reviewer.code : silent ? crypto.randomUUID() : generateCode(otp.digits);
  const expiresAt = addMinutes(now, purpose === "sign_in" ? otp.expiresMinutes : otp.deleteCodeExpiresMinutes);
  const challenge = {
    id,
    phoneHash: hash,
    purpose,
    codeHmac: codeHmac(config, id, code),
    now,
    expiresAt,
    deliveryStatus: reviewer ? ("reviewer" as const) : ("pending" as const),
  };
  const answer = { challengeId: id, expiresAt: expiresAt.toISOString() };

  const insert = db.transaction(() => {
    insertChallenge(db, challenge);
    // One second over the cooldown: the marks count whole seconds.
    markOnce(db, askerKey(id), now, otp.resendCooldownSeconds + 1);
  });

  if (reviewer || silent) {
    // Nothing is sent. The reviewer's new code replaces the old one at once; a silent challenge leaves every other row alone.
    db.transaction(() => {
      if (reviewer) voidOpenChallenges(db, hash, now);
      insert();
    })();
    return answer;
  }

  insert();
  let result: Awaited<ReturnType<typeof app.sender.send>>;
  app.codesInFlight += 1;
  try {
    result = await app.sender.send({ phone: e164, code });
  } catch {
    result = { ok: false, errorCode: null };
  } finally {
    // Nothing waits between here and `addUse` below, so the code is always counted in one place or the other.
    app.codesInFlight -= 1;
  }
  if (!result.ok) {
    recordSendFailed(db, id, result.errorCode, now);
    // 131042 means the WhatsApp account's billing is not in order: nothing will send until a person fixes it.
    await app.alerts.notify(
      result.errorCode === "131042" ? "whatsapp_131042" : "whatsapp_send_failed",
      result.errorCode === "131042"
        ? "WhatsApp refused to send a sign-in code (131042, billing). Check the WhatsApp Business payment method."
        : `WhatsApp could not send a sign-in code (error ${result.errorCode ?? "none"}).`,
    );
    throw new AppError(503, "otp_send_failed", "we could not send the code, try again in a minute");
  }
  const sent = result;
  db.transaction(() => {
    voidOpenChallenges(db, hash, now, id);
    recordSent(db, id, sent.wamid, sent.deliveryStatus ?? "sent", sent.errorCode ?? null);
    addUse(db, OTP_SENDS_KEY, sendRule, now);
  })();
  return answer;
}

/**
 * What the unauthenticated status poll is told: `failed` when WhatsApp could not deliver (an error, or a number with no WhatsApp),
 * otherwise `sent`. Whether the message was delivered or read, and which numbers have WhatsApp, are not the caller's to learn.
 */
export function challengeDeliveryStatus(app: AppContext, challengeId: string, now: Date): OtpDeliveryStatus | null {
  const row = getChallenge(app.db, challengeId);
  if (row === null || new Date(row.expires_at).getTime() <= now.getTime()) return null;
  return row.delivery_state === "failed" || row.delivery_state === "undeliverable" ? "failed" : "sent";
}

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Checks a code without spending it, and returns its challenge id. Every problem with the code (unknown, someone else's, used,
 * cancelled, expired, wrong) is the same 400, so the answer teaches nothing. Each wrong try is counted atomically and the challenge
 * is cancelled at the fifth. One case is told apart: the caller's own sign-in code offered to confirm a deletion is a 403, so a code
 * that opened a session cannot end the account.
 */
async function checkCode(
  app: AppContext,
  input: { challengeId: string; code: string },
  e164: string,
  purpose: ChallengeRow["purpose"],
  now: Date,
): Promise<string> {
  const { config, db } = app;
  // The store-review number has a fixed code and may ask for codes without limit, so its wrong tries are capped for the IST day.
  const failRule: RateRule = { limit: config.tunables.otp.reviewerFailCapPerDay, window: "ist_day" };
  const failKey = rateKey(config.otpPepper, "otp:reviewer:fail", e164);
  const reviewer = config.reviewer !== null && config.reviewer.phone === e164;
  if (reviewer && usedNow(db, failKey, failRule, now) >= failRule.limit) {
    await app.alerts.notify(
      "otp_reviewer_locked",
      "The store-review number has used up its wrong tries for today; its sign-in is refused until the IST day ends.",
    );
    throw invalidCode();
  }

  const challenge = getChallenge(db, input.challengeId);
  const at = now.toISOString();
  if (challenge === null || !sameHash(challenge.phone_hash, phoneHash(config, e164))) throw invalidCode();
  if (challenge.purpose !== purpose) {
    if (purpose === "delete_account") throw new AppError(403, "forbidden", "that code cannot be used to delete the account");
    throw invalidCode();
  }
  if (challenge.consumed_at !== null || challenge.voided_at !== null || challenge.expires_at <= at) throw invalidCode();

  const max = config.tunables.otp.maxAttempts;
  const counted = db
    .query("UPDATE otp_challenge SET attempts = attempts + 1 WHERE id = ? AND attempts < ? AND consumed_at IS NULL AND voided_at IS NULL")
    .run(challenge.id, max);
  if (counted.changes === 0) throw invalidCode();
  if (!sameHash(challenge.code_hmac, codeHmac(config, challenge.id, input.code))) {
    if (reviewer) addUse(db, failKey, failRule, now);
    if (challenge.attempts + 1 >= max)
      db.query("UPDATE otp_challenge SET voided_at = ? WHERE id = ? AND voided_at IS NULL").run(at, challenge.id);
    throw invalidCode();
  }
  return challenge.id;
}

/** Spends a checked code. A second request that got there first leaves nothing to spend, which is the same 400. */
function spendCode(app: AppContext, challengeId: string, now: Date): void {
  const consumed = app.db
    .query("UPDATE otp_challenge SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND voided_at IS NULL")
    .run(now.toISOString(), challengeId);
  if (consumed.changes === 0) throw invalidCode();
}

/** Confirms deleting the member's own account: the code must be a `delete_account` code sent to this number. */
export async function confirmDeleteCode(
  app: AppContext,
  input: { challengeId: string; code: string },
  e164: string,
  now: Date,
): Promise<void> {
  spendCode(app, await checkCode(app, input, e164, "delete_account", now), now);
}

/**
 * Checks a code and signs the person in. The member and the first consent record are made here, once, the first time a number signs
 * in. The code is spent in the same transaction that makes the member and the session, so a failure in between leaves it good.
 */
export async function verifyOtp(app: AppContext, input: OtpVerifyRequest, now: Date): Promise<TokenPair> {
  const { config, db } = app;
  if (input.noticeVersion !== NOTICE_VERSION)
    throw new AppError(400, "unknown_notice_version", "the privacy notice has been updated, reload the app");
  const e164 = normalizePhone(input.phone, config.phoneAllowlist);
  if (e164 === null) throw new AppError(400, "bad_phone", "enter a mobile number with its country code");
  const challengeId = await checkCode(app, input, e164, "sign_in", now);

  const session = db.transaction(() => {
    spendCode(app, challengeId, now);
    // The ban list is read again here: a number can be banned between the request and the code being typed.
    if (isPhoneRefused(db, config.banPepper, e164)) throw unavailable();
    let member = getMemberByPhone(db, e164);
    if (member === null) {
      member = createMember(db, e164, now, banReason(db, config.banPepper, e164) === "downvote_stop");
    } else if (member.state === "banned" || member.deleted_at !== null) {
      throw unavailable();
    } else if (member.state === "suspended") {
      throw new AppError(403, "account_suspended", "this account is suspended");
    }
    recordConsent(db, member.id, input.noticeVersion, now);
    return { memberId: member.id, ...startSession(app, member.id, now) };
  })();
  return tokenPair(app, session.memberId, session.id, session.refreshToken, now);
}

/** A reply to a code message, from the WhatsApp webhook. */
export interface NotRequestedReply {
  /** The reply's own message id, so a delivery Meta repeats acts once. */
  messageId: string;
  phone: string;
  /** The id of the code message the button was on. */
  contextId: string;
}

/**
 * "I did not request this code" (the WhatsApp button). It counts only as an answer to this number's own code message sent within
 * the block window, and once per reply; anything else (no such message, another number's, a stale one, a repeat) is ignored. Then
 * the number gets no code for 24 hours and any open code stops working. When the code was a delete code, someone holding the
 * member's session asked for it, so the member is signed out everywhere. Returns whether it acted.
 */
export function handleNotRequested(app: AppContext, reply: NotRequestedReply, now: Date): boolean {
  const { config, db } = app;
  const hours = config.tunables.otp.notRequestedBlockHours;
  const hash = phoneHash(config, reply.phone);
  const challenge = getChallengeByWamid(db, reply.contextId);
  if (challenge === null || !sameHash(challenge.phone_hash, hash)) return false;
  if (now.getTime() - new Date(challenge.created_at).getTime() >= hours * 60 * 60 * 1000) return false;
  if (!markOnce(db, rateKey(config.otpPepper, "whatsapp:reply", reply.messageId), now, hours * 60 * 60)) return false;
  blockPhone(db, config.otpPepper, reply.phone, now, hours);
  voidOpenChallenges(db, hash, now);
  if (challenge.purpose === "delete_account") {
    const member = getMemberByPhone(db, reply.phone);
    if (member !== null) revokeAllSessions(db, member.id, now);
  }
  return true;
}
