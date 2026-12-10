import { describe, expect, test } from "bun:test";
import type { AdminFiles } from "../src/admin/files.js";
import { type AdminContext, apiResponse } from "../src/admin/server.js";
import type { AccountDetail } from "../src/social/adminReads.js";
import { banReason, isPhoneRefused, writeBan } from "../src/social/bans.js";
import { getMember } from "../src/social/members.js";
import { addNotice } from "../src/social/notices.js";
import { memoryStore } from "../src/utils/objectStore.js";
import { type TestApp, testApp } from "./appHelpers.js";
import { memberSession, type Session } from "./helpers/appFixture.js";

const TOKEN = "admin-token-for-tests";

interface Rig {
  t: TestApp;
  members: Session[];
  files: AdminFiles;
  call(method: string, path: string, body?: unknown, options?: { token?: string | null }): Promise<Response>;
}

/** Four signed-in members and an admin context over the same database. */
async function rig(options: { pepper?: string | null } = {}): Promise<Rig> {
  const t = await testApp();
  const members: Session[] = [];
  for (const index of [0, 1, 2, 3]) members.push(await memberSession(t, index));
  const files: AdminFiles = { store: memoryStore({ now: () => t.clock(), link: (key) => key }) };
  const ctx: AdminContext = {
    read: t.db,
    write: t.db,
    agentRunsDir: "/nonexistent",
    token: TOKEN,
    files,
    banPepper: options.pepper === undefined ? t.app.config.banPepper : options.pepper,
    now: () => t.clock(),
    startRun: () => ({ runId: "r", logPath: "x" }),
  };
  return {
    t,
    members,
    files,
    call: (method, path, body, o = {}) =>
      apiResponse(
        ctx,
        new Request(`http://127.0.0.1:3001${path}`, {
          method,
          headers: {
            ...(body === undefined ? {} : { "content-type": "application/json" }),
            ...(o.token === null ? {} : { authorization: `Bearer ${o.token ?? TOKEN}` }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      ),
  };
}

const actions = (t: TestApp, action: string) =>
  t.db.query("SELECT * FROM operator_action WHERE action = ? ORDER BY id").all(action) as {
    id: string;
    action: string;
    subject_kind: string;
    subject_id: string;
    detail: string | null;
  }[];

describe("admin accounts", () => {
  test("suspend: signed out, a 403 on the next call, one action row", async () => {
    const s = await rig();
    const [a, b] = s.members as [Session, Session];
    const response = await s.call("POST", `/api/accounts/${b.memberId}/suspend`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ memberId: b.memberId, status: "suspended" });
    expect(getMember(s.t.db, b.memberId)).toMatchObject({ state: "suspended", state_reason: "operator" });
    expect(s.t.db.query("SELECT COUNT(*) AS n FROM auth_session WHERE member_id = ? AND revoked_at IS NULL").get(b.memberId)).toEqual({
      n: 0,
    });
    expect((await s.t.call("GET", "/me", { token: b.token })).status).toBe(403);
    expect((await s.t.call("GET", "/me", { token: a.token })).status).toBe(200);
    expect(actions(s.t, "member_suspend")).toMatchObject([{ subject_kind: "member", subject_id: b.memberId }]);
    // A second suspend is refused and writes nothing more.
    expect((await s.call("POST", `/api/accounts/${b.memberId}/suspend`)).status).toBe(409);
    expect(actions(s.t, "member_suspend")).toHaveLength(1);
    expect((await s.call("POST", "/api/accounts/nobody/suspend")).status).toBe(404);
  });

  test("reinstate puts the account back and writes an action row", async () => {
    const s = await rig();
    const b = s.members[1] as Session;
    await s.call("POST", `/api/accounts/${b.memberId}/suspend`);
    const response = await s.call("POST", `/api/accounts/${b.memberId}/reinstate`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ memberId: b.memberId, status: "active" });
    expect(getMember(s.t.db, b.memberId)).toMatchObject({ state: "active", state_reason: null });
    expect(actions(s.t, "member_reinstate")).toMatchObject([{ subject_kind: "member", subject_id: b.memberId }]);
    expect((await s.t.call("GET", "/me", { token: (await s.t.signIn(b.phone)).accessToken })).status).toBe(200);
    // An active account cannot be reinstated.
    expect((await s.call("POST", `/api/accounts/${b.memberId}/reinstate`)).status).toBe(409);
  });

  test("reinstate takes a stopped member's stop row off the ban list", async () => {
    const s = await rig();
    const b = s.members[1] as Session;
    s.t.db.query("UPDATE member SET state = 'stopped', state_reason = 'downvote_stop' WHERE id = ?").run(b.memberId);
    writeBan(s.t.db, s.t.app.config.banPepper, b.phone, "downvote_stop", s.t.clock());
    expect((await s.call("POST", `/api/accounts/${b.memberId}/reinstate`)).status).toBe(200);
    expect(getMember(s.t.db, b.memberId)?.state).toBe("active");
    expect(banReason(s.t.db, s.t.app.config.banPepper, b.phone)).toBeNull();
  });

  test("ban: the account is erased, the number is on the list, the files go, one action row", async () => {
    const s = await rig();
    const b = s.members[1] as Session;
    await s.files.store.put(`photos/${b.memberId}.jpg`, new Uint8Array([1]), "image/jpeg");
    const response = await s.call("POST", `/api/accounts/${b.memberId}/ban`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ memberId: b.memberId, status: "banned" });
    expect(getMember(s.t.db, b.memberId)).toMatchObject({ state: "deleted", state_reason: "ban", phone: null });
    expect(banReason(s.t.db, s.t.app.config.banPepper, b.phone)).toBe("operator");
    expect(await s.files.store.get(`photos/${b.memberId}.jpg`)).toBeNull();
    expect(s.t.db.query("SELECT COUNT(*) AS n FROM ban").get()).toEqual({ n: 1 });
    expect(actions(s.t, "member_ban")).toMatchObject([{ subject_kind: "member", subject_id: b.memberId }]);
    // The banned number gets the usual answer, but no message.
    const sent = s.t.sender.sent.length;
    expect((await s.t.call("POST", "/auth/otp", { body: { phone: b.phone, purpose: "sign_in" } })).status).toBe(200);
    expect(s.t.sender.sent).toHaveLength(sent);
    expect((await s.call("POST", `/api/accounts/${b.memberId}/ban`)).status).toBe(404);
  });

  test("erase on request: the same erasure as a self deletion, no ban row, the number can sign up again, one action row", async () => {
    const s = await rig();
    const b = s.members[1] as Session;
    await s.files.store.put(`photos/${b.memberId}.jpg`, new Uint8Array([1]), "image/jpeg");
    s.t.db.query("UPDATE member_private SET photo_key = ? WHERE member_id = ?").run(`photos/${b.memberId}.jpg`, b.memberId);
    const consents = s.t.db.query("SELECT COUNT(*) AS n FROM consent_record WHERE member_id = ?").get(b.memberId);

    const response = await s.call("POST", `/api/accounts/${b.memberId}/erase`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ memberId: b.memberId, status: "deleted" });
    expect(getMember(s.t.db, b.memberId)).toMatchObject({ state: "deleted", state_reason: "request", phone: null });
    expect(s.t.db.query("SELECT COUNT(*) AS n FROM ban").get()).toEqual({ n: 0 });
    expect(banReason(s.t.db, s.t.app.config.banPepper, b.phone)).toBeNull();
    expect(isPhoneRefused(s.t.db, s.t.app.config.banPepper, b.phone)).toBe(false);
    expect(await s.files.store.get(`photos/${b.memberId}.jpg`)).toBeNull();
    expect(s.t.db.query("SELECT COUNT(*) AS n FROM member_private WHERE member_id = ?").get(b.memberId)).toEqual({ n: 0 });
    // Consent stays under the tombstone id, as for a self deletion.
    expect(s.t.db.query("SELECT COUNT(*) AS n FROM consent_record WHERE member_id = ?").get(b.memberId)).toEqual(consents);
    expect(actions(s.t, "member_erase_request")).toMatchObject([{ subject_kind: "member", subject_id: b.memberId, detail: null }]);
    expect(actions(s.t, "member_ban")).toHaveLength(0);

    const again = await s.t.signIn(b.phone);
    const me = await s.t.call("GET", "/me", { token: again.accessToken });
    expect(me.status).toBe(200);
    const row = s.t.db
      .query("SELECT m.id, m.state AS status FROM member m JOIN member_private p ON p.member_id = m.id WHERE p.phone = ?")
      .get(b.phone) as { id: string; status: string };
    expect(row.id).not.toBe(b.memberId);
    expect(row.status).toBe("active");

    expect((await s.call("POST", `/api/accounts/${b.memberId}/erase`)).status).toBe(404);
    expect(actions(s.t, "member_erase_request")).toHaveLength(1);
  });

  test("an account is found by the number on it, written the way the operator typed it, and an erased number finds nobody", async () => {
    const s = await rig();
    const b = s.members[1] as Session;
    const found = await s.call("POST", "/api/accounts/find", { phone: b.phone });
    expect(found.status).toBe(200);
    expect(await found.json()).toEqual({ memberId: b.memberId });
    expect((await s.call("POST", "/api/accounts/find", { phone: b.phone.replace("+91", "+91 ") })).status).toBe(200);
    expect((await s.call("POST", "/api/accounts/find", { phone: "nonsense" })).status).toBe(400);
    expect((await s.call("POST", "/api/accounts/find", { phone: b.phone, extra: 1 })).status).toBe(400);
    expect((await s.call("POST", "/api/accounts/find", { phone: "+12025550177" })).status).toBe(404);
    await s.call("POST", `/api/accounts/${b.memberId}/erase`);
    expect((await s.call("POST", "/api/accounts/find", { phone: b.phone })).status).toBe(404);
  });

  test("erase on request needs no ban pepper", async () => {
    const s = await rig({ pepper: null });
    const b = s.members[1] as Session;
    expect((await s.call("POST", `/api/accounts/${b.memberId}/erase`)).status).toBe(200);
    expect(getMember(s.t.db, b.memberId)?.state).toBe("deleted");
  });

  test("the account page shows the erase on request in the actions", async () => {
    const s = await rig();
    const b = s.members[1] as Session;
    await s.call("POST", `/api/accounts/${b.memberId}/erase`);
    const detail = (await (await s.call("GET", `/api/accounts/${b.memberId}`)).json()) as AccountDetail;
    expect(detail).toMatchObject({ status: "deleted", statusReason: "request" });
    expect(detail.actions.map((x) => x.action)).toContain("member_erase_request");
  });

  test("ban without the pepper is 503 and the account is untouched", async () => {
    const s = await rig({ pepper: null });
    const b = s.members[1] as Session;
    expect((await s.call("POST", `/api/accounts/${b.memberId}/ban`)).status).toBe(503);
    expect(getMember(s.t.db, b.memberId)?.state).toBe("active");
    expect(actions(s.t, "member_ban")).toHaveLength(0);
  });

  test("the account page shows status and what the operator did, and 404s for nobody", async () => {
    const s = await rig();
    const b = s.members[1] as Session;
    await s.call("POST", `/api/accounts/${b.memberId}/suspend`);
    const response = await s.call("GET", `/api/accounts/${b.memberId}`);
    expect(response.status).toBe(200);
    const account = (await response.json()) as AccountDetail;
    expect(account).toMatchObject({
      memberId: b.memberId,
      status: "suspended",
      statusReason: "operator",
      firstName: "Member1",
      phone: b.phone,
      activeSessions: 0,
    });
    expect(account.actions.map((x) => x.action)).toEqual(["member_suspend"]);
    expect((await s.call("GET", "/api/accounts/nobody")).status).toBe(404);
  });
});

describe("admin ban list", () => {
  test("lifting removes the row, writes an action row with no number and no hash, and lets the number sign up", async () => {
    const s = await rig();
    const b = s.members[1] as Session;
    await s.call("POST", `/api/accounts/${b.memberId}/ban`);
    const sent = s.t.sender.sent.length;
    expect((await s.t.call("POST", "/auth/otp", { body: { phone: b.phone, purpose: "sign_in" } })).status).toBe(200);
    expect(s.t.sender.sent).toHaveLength(sent);
    s.t.clock.advance(31 * 1000);
    const response = await s.call("POST", "/api/bans/lift", { phone: b.phone });
    expect(response.status).toBe(200);
    expect(s.t.db.query("SELECT COUNT(*) AS n FROM ban").get()).toEqual({ n: 0 });
    const rows = actions(s.t, "ban_lift");
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(b.phone);
    expect(JSON.stringify(rows)).not.toMatch(/[0-9a-f]{64}/);
    const tokens = await s.t.signIn(b.phone);
    expect(tokens.accessToken.length).toBeGreaterThan(20);
    // A second lift finds nothing and writes nothing.
    expect((await s.call("POST", "/api/bans/lift", { phone: b.phone })).status).toBe(404);
    expect(actions(s.t, "ban_lift")).toHaveLength(1);
  });

  test("a number the service cannot hold, an unknown field and a missing phone are 400", async () => {
    const s = await rig();
    for (const body of [{ phone: "12345" }, { phone: "+1 202 555 0100", extra: true }, {}]) {
      expect((await s.call("POST", "/api/bans/lift", body)).status).toBe(400);
    }
  });

  test("an Indian number written with spaces is read the same as +91 and ten digits", async () => {
    const s = await rig();
    // Built from parts so this file holds no real-looking number.
    const ten = ["98765", "43210"];
    writeBan(s.t.db, s.t.app.config.banPepper, `+91${ten.join("")}`, "operator", s.t.clock());
    expect((await s.call("POST", "/api/bans/lift", { phone: ten.join(" ") })).status).toBe(200);
    expect(s.t.db.query("SELECT COUNT(*) AS n FROM ban").get()).toEqual({ n: 0 });
  });

  test("a pepper that is not the app's is 503 on every route that hashes a number, and nothing changes", async () => {
    const s = await rig({ pepper: "a-different-pepper-0123456789abcdef" });
    const b = s.members[1] as Session;
    await s.call("POST", `/api/accounts/${b.memberId}/suspend`);
    for (const [method, path, body] of [
      ["POST", `/api/accounts/${b.memberId}/ban`, undefined],
      ["POST", "/api/bans/lift", { phone: b.phone }],
      ["POST", `/api/accounts/${b.memberId}/reinstate`, undefined],
    ] as const) {
      const response = await s.call(method, path, body);
      expect([path, response.status]).toEqual([path, 503]);
    }
    expect(getMember(s.t.db, b.memberId)?.state).toBe("suspended");
    expect(s.t.db.query("SELECT COUNT(*) AS n FROM ban").get()).toEqual({ n: 0 });
  });

  test("without the pepper lifting is 503", async () => {
    const s = await rig({ pepper: null });
    expect((await s.call("POST", "/api/bans/lift", { phone: "+12025550100" })).status).toBe(503);
  });
});

describe("admin failed notices", () => {
  test("lists notices that were stale, had no device, were not sent or had a refused delivery, and nothing else", async () => {
    const s = await rig();
    const [a, b, c, d] = s.members as [Session, Session, Session, Session];
    const now = s.t.clock();
    const make = (who: Session, key: string, state: string) => {
      const id = addNotice(s.t.db, {
        memberId: who.memberId,
        kind: "group_smaller",
        planId: null,
        groupId: null,
        dedupeKey: key,
        now,
      }) as string;
      s.t.db.query("UPDATE notice SET push_state = ? WHERE id = ?").run(state, id);
      return id;
    };
    const stale = make(a, "k-stale", "stale");
    const noDevice = make(b, "k-nodevice", "no_device");
    const notSent = make(c, "k-notsent", "not_sent");
    const sentButRefused = make(d, "k-refused", "sent");
    make(a, "k-sent", "sent");
    make(b, "k-pending", "pending");
    const device = s.t.db.query("SELECT id FROM device WHERE member_id = ?").get(d.memberId) as { id: string } | null;
    const deviceId = device?.id ?? "device-d";
    if (device === null) {
      s.t.db
        .query(
          "INSERT INTO device (id, member_id, session_id, expo_token, platform, created_at, last_seen_at) VALUES (?1, ?2, (SELECT id FROM auth_session WHERE member_id = ?2 LIMIT 1), ?3, 'android', ?4, ?4)",
        )
        .run(deviceId, d.memberId, "ExponentPushToken[fake-d]", now.toISOString());
    }
    s.t.db
      .query(
        "INSERT INTO push_delivery (id, notice_id, device_id, state, error_code, created_at) VALUES (?, ?, ?, 'failed', 'MessageRateExceeded', ?)",
      )
      .run("delivery-1", sentButRefused, deviceId, now.toISOString());

    const response = await s.call("GET", "/api/notices?status=failed");
    expect(response.status).toBe(200);
    const { notices } = (await response.json()) as {
      notices: { noticeId: string; pushState: string; failedDeliveries: number; errorCodes: string[] }[];
    };
    expect(notices.map((n) => n.noticeId).sort()).toEqual([stale, noDevice, notSent, sentButRefused].sort());
    expect(notices.find((n) => n.noticeId === sentButRefused)).toMatchObject({
      pushState: "sent",
      failedDeliveries: 1,
      errorCodes: ["MessageRateExceeded"],
    });
    expect(notices.find((n) => n.noticeId === stale)).toMatchObject({ pushState: "stale", failedDeliveries: 0, errorCodes: [] });
    // No notice text or member name, only the kind and ids.
    expect(JSON.stringify(notices)).not.toContain("Member");
    expect((await s.call("GET", "/api/notices?status=sent")).status).toBe(400);
  });
});

describe("admin routes need the token", () => {
  test("every M4 route is 401 without the bearer token and changes nothing", async () => {
    const s = await rig();
    const b = s.members[1] as Session;
    const before = JSON.stringify(s.t.db.query("SELECT * FROM member").all());
    const routes: [string, string, unknown?][] = [
      ["GET", `/api/accounts/${b.memberId}`],
      ["POST", `/api/accounts/${b.memberId}/suspend`],
      ["POST", `/api/accounts/${b.memberId}/reinstate`],
      ["POST", "/api/accounts/find", { phone: b.phone }],
      ["POST", `/api/accounts/${b.memberId}/erase`],
      ["POST", `/api/accounts/${b.memberId}/ban`],
      ["POST", "/api/bans/lift", { phone: "+12025550100" }],
      ["GET", "/api/notices?status=failed"],
    ];
    for (const [method, path, body] of routes) {
      expect([method, path, (await s.call(method, path, body, { token: null })).status]).toEqual([method, path, 401]);
      expect([method, path, (await s.call(method, path, body, { token: "wrong" })).status]).toEqual([method, path, 401]);
    }
    expect(JSON.stringify(s.t.db.query("SELECT * FROM member").all())).toBe(before);
  });

  test("a wrong method on an M4 path is 405", async () => {
    const s = await rig();
    expect((await s.call("GET", "/api/bans/lift")).status).toBe(405);
    expect((await s.call("DELETE", "/api/notices")).status).toBe(405);
    expect((await s.call("GET", "/api/accounts/x/erase")).status).toBe(405);
  });
});
