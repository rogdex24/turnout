import { describe, expect, test } from "bun:test";
import { banHash, banReason, isPhoneRefused, pepperCheck, recordPepper, removeBan, writeBan } from "../src/social/bans.js";
import { eraseMember } from "../src/social/deletion.js";
import { getMemberByPhone } from "../src/social/members.js";
import { banMember, liftBan } from "../src/social/operator.js";
import { PHONES, testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";

const PEPPER = "a-test-ban-pepper-0123456789abcdef";
const NOW = new Date("2026-10-27T06:00:00Z");

async function setup() {
  const t = await testApp();
  return { t, pepper: t.app.config.banPepper };
}

async function requestCode(t: Awaited<ReturnType<typeof testApp>>, phone: string) {
  return t.call("POST", "/auth/otp", { body: { phone, purpose: "sign_in" } });
}

describe("ban list", () => {
  test("the hash is HMAC-SHA256 of the E.164 number, keyed by the pepper, and differs by pepper", () => {
    const hash = banHash(PEPPER, PHONES[0] as string);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain((PHONES[0] as string).slice(1));
    expect(banHash("another-pepper-0123456789abcdef0123", PHONES[0] as string)).not.toBe(hash);
    expect(banHash(PEPPER, PHONES[0] as string)).toBe(hash);
  });

  test("a row holds a hash, a reason and a time, and no user id", async () => {
    const { t } = await setup();
    writeBan(t.db, PEPPER, PHONES[0] as string, "operator", NOW);
    const columns = (t.db.query("PRAGMA table_info(ban_list)").all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(["phone_hash", "reason", "created_at"]);
    expect(t.db.query("SELECT COUNT(*) AS n FROM ban_list").get()).toEqual({ n: 1 });
  });

  test("a second write for the same number changes nothing, except a stop moving up to a ban", async () => {
    const { t } = await setup();
    const phone = PHONES[0] as string;
    expect(writeBan(t.db, PEPPER, phone, "downvote_stop", NOW)).toBe(true);
    expect(writeBan(t.db, PEPPER, phone, "downvote_stop", NOW)).toBe(false);
    expect(writeBan(t.db, PEPPER, phone, "report_upheld", NOW)).toBe(true);
    expect(banReason(t.db, PEPPER, phone)).toBe("report_upheld");
    expect(writeBan(t.db, PEPPER, phone, "downvote_stop", NOW)).toBe(false);
    expect(writeBan(t.db, PEPPER, phone, "operator", NOW)).toBe(false);
    expect(t.db.query("SELECT COUNT(*) AS n FROM ban_list").get()).toEqual({ n: 1 });
  });

  test("only report_upheld and operator refuse; a stop does not", async () => {
    const { t } = await setup();
    const [a, b, c] = [PHONES[0], PHONES[1], PHONES[2]] as string[];
    writeBan(t.db, PEPPER, a as string, "report_upheld", NOW);
    writeBan(t.db, PEPPER, b as string, "downvote_stop", NOW);
    writeBan(t.db, PEPPER, c as string, "operator", NOW);
    expect(isPhoneRefused(t.db, PEPPER, a as string)).toBe(true);
    expect(isPhoneRefused(t.db, PEPPER, b as string)).toBe(false);
    expect(isPhoneRefused(t.db, PEPPER, c as string)).toBe(true);
    expect(isPhoneRefused(t.db, PEPPER, PHONES[3] as string)).toBe(false);
  });

  test("a banned number is refused at request without saying so: the usual answer, no send, a challenge no code can verify", async () => {
    const { t, pepper } = await setup();
    const phone = PHONES[0] as string;
    writeBan(t.db, pepper, phone, "report_upheld", t.clock());
    const response = await requestCode(t, phone);
    expect(response.status).toBe(200);
    const { challengeId } = (await response.json()) as { challengeId: string };
    expect(t.sender.sent).toHaveLength(0);
    for (const code of ["000000", "123456", "999999"]) {
      const verified = await t.call("POST", "/auth/otp/verify", { body: { challengeId, phone, code, noticeVersion: "2026-10-26" } });
      expect(verified.status).toBe(400);
    }
  });

  test("a number banned after the code was sent is refused at verify, with no session and no member", async () => {
    const { t, pepper } = await setup();
    const phone = PHONES[0] as string;
    const requested = await requestCode(t, phone);
    const { challengeId } = (await requested.json()) as { challengeId: string };
    const code = t.sender.lastCode(phone);
    writeBan(t.db, pepper, phone, "operator", t.clock());
    const verified = await t.call("POST", "/auth/otp/verify", { body: { challengeId, phone, code, noticeVersion: "2026-10-26" } });
    expect(verified.status).toBe(403);
    expect(((await verified.json()) as { error: { code: string } }).error.code).toBe("sign_in_unavailable");
    expect(getMemberByPhone(t.db, phone)).toBeNull();
    expect(t.db.query("SELECT COUNT(*) AS n FROM auth_session").get()).toEqual({ n: 0 });
  });

  test("lifting a ban lets the number sign up", async () => {
    const { t, pepper } = await setup();
    const phone = PHONES[0] as string;
    writeBan(t.db, pepper, phone, "report_upheld", t.clock());
    expect((await requestCode(t, phone)).status).toBe(200);
    expect(t.sender.sent).toHaveLength(0);
    expect(removeBan(t.db, pepper, phone)).toBe(true);
    t.clock.advance(31 * 1000);
    expect(removeBan(t.db, pepper, phone)).toBe(false);
    const tokens = await t.signIn(phone);
    expect(tokens.accessToken.length).toBeGreaterThan(20);
    expect(getMemberByPhone(t.db, phone)?.status).toBe("active");
  });

  test("a stopped number signs up as a stopped member who can still sign in", async () => {
    const { t, pepper } = await setup();
    const phone = PHONES[0] as string;
    writeBan(t.db, pepper, phone, "downvote_stop", t.clock());
    const tokens = await t.signIn(phone);
    const member = getMemberByPhone(t.db, phone);
    expect(member?.status).toBe("stopped");
    expect(member?.status_reason).toBe("downvote_stop");
    const me = await t.call("GET", "/me", { token: tokens.accessToken });
    expect(me.status).toBe(200);
  });

  test("the operator's ban writes one row with no member id, erases the account, and the number is refused at request and at verify", async () => {
    const { t, pepper } = await setup();
    const who = await memberSession(t, 0);
    const result = banMember(t.db, pepper, who.memberId, t.clock(), t.app.config.tunables);
    expect(result.ok).toBe(true);
    expect(t.db.query("SELECT reason FROM ban_list").all()).toEqual([{ reason: "operator" }]);
    expect(banReason(t.db, pepper, who.phone)).toBe("operator");
    expect(getMemberByPhone(t.db, who.phone)).toBeNull();
    const sent = t.sender.sent.length;
    expect((await requestCode(t, who.phone)).status).toBe(200);
    expect(t.sender.sent).toHaveLength(sent);
    expect(t.db.query("SELECT COUNT(*) AS n FROM auth_session WHERE member_id = ? AND revoked_at IS NULL").get(who.memberId)).toEqual({
      n: 0,
    });
  });

  test("a self-deletion leaves the table exactly as it was, and the same number signs up fresh", async () => {
    const { t, pepper } = await setup();
    writeBan(t.db, pepper, PHONES[3] as string, "operator", NOW);
    const before = t.db.query("SELECT phone_hash, reason, created_at FROM ban_list ORDER BY phone_hash").all();
    const who = await memberSession(t, 0);
    expect(eraseMember(t.db, who.memberId, { kind: "self" }, t.clock(), t.app.config.tunables).ok).toBe(true);
    expect(t.db.query("SELECT phone_hash, reason, created_at FROM ban_list ORDER BY phone_hash").all()).toEqual(before);
    expect(isPhoneRefused(t.db, pepper, who.phone)).toBe(false);
    const again = await t.signIn(who.phone);
    expect(again.accessToken.length).toBeGreaterThan(20);
    expect(getMemberByPhone(t.db, who.phone)?.id).not.toBe(who.memberId);
  });

  test("the operator's lift takes the number off, records the action without the number, and the number can sign up", async () => {
    const { t, pepper } = await setup();
    const who = await memberSession(t, 0);
    banMember(t.db, pepper, who.memberId, t.clock(), t.app.config.tunables);
    expect(liftBan(t.db, pepper, who.phone, t.clock())).toEqual({ ok: true });
    expect(liftBan(t.db, pepper, who.phone, t.clock())).toEqual({ ok: false });
    expect(t.db.query("SELECT COUNT(*) AS n FROM ban_list").get()).toEqual({ n: 0 });
    expect(t.db.query("SELECT detail FROM operator_action WHERE action = 'ban_lift'").all()).toEqual([{ detail: null }]);
    expect((await t.signIn(who.phone)).accessToken.length).toBeGreaterThan(20);
  });

  test("the app records a fingerprint of the pepper at start: one row, not the pepper, and the same value reads as a match", async () => {
    const { t, pepper } = await setup();
    const rows = t.db.query("SELECT fingerprint FROM ban_pepper_check").all() as { fingerprint: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]?.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]?.fingerprint).not.toContain(pepper);
    expect(pepperCheck(t.db, pepper)).toBe("match");
    expect(pepperCheck(t.db, "another-pepper-0123456789abcdef0123")).toBe("mismatch");
  });

  test("a restart with the same pepper keeps one row; a database the app never started on has nothing to compare", async () => {
    const { t, pepper } = await setup();
    recordPepper(t.db, pepper, NOW);
    recordPepper(t.db, pepper, NOW);
    expect(t.db.query("SELECT COUNT(*) AS n FROM ban_pepper_check").get()).toEqual({ n: 1 });
    t.db.query("DELETE FROM ban_pepper_check").run();
    expect(pepperCheck(t.db, pepper)).toBe("unknown");
  });
});
