import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { rateKey } from "../src/app-api/rateLimit.js";
import { DID_NOT_REQUEST_PAYLOAD } from "../src/app-api/routes/whatsappWebhook.js";
import { PHONES, type TestApp, testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";

const SECRET = "test-app-secret";

const sign = (body: string, secret = SECRET): string => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

const post = (t: TestApp, payload: unknown, signature?: string | null) => {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signature !== null) headers["x-hub-signature-256"] = signature ?? sign(body);
  return t.call("POST", "/webhooks/whatsapp", { rawBody: body, headers });
};

const statusPayload = (wamid: string, status: string, code?: number) => ({
  entry: [{ changes: [{ value: { statuses: [{ id: wamid, status, ...(code === undefined ? {} : { errors: [{ code }] }) }] } }] }],
});

async function challengeStatus(t: TestApp, phone: string): Promise<{ id: string; wamid: string; status: string; error: string | null }> {
  await t.call("POST", "/auth/otp", { body: { phone, purpose: "sign_in" } });
  const row = t.db
    .query("SELECT id, wamid, delivery_status, delivery_error_code FROM otp_challenge ORDER BY created_at DESC, rowid DESC LIMIT 1")
    .get() as Record<string, string | null>;
  return {
    id: row.id as string,
    wamid: row.wamid as string,
    status: row.delivery_status as string,
    error: (row.delivery_error_code ?? null) as string | null,
  };
}

const statusOf = (t: TestApp, wamid: string) =>
  t.db.query("SELECT delivery_status, delivery_error_code FROM otp_challenge WHERE wamid = ?").get(wamid) as {
    delivery_status: string;
    delivery_error_code: string | null;
  };

describe("webhook verification", () => {
  test("GET echoes the challenge only for the right token", async () => {
    const t = await testApp();
    const good = await t.call("GET", "/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify-token&hub.challenge=12345");
    expect(good.status).toBe(200);
    expect(await good.text()).toBe("12345");
    const bad = await t.call("GET", "/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=12345");
    expect(bad.status).toBe(403);
    expect((await t.call("GET", "/webhooks/whatsapp?hub.mode=subscribe&hub.challenge=1")).status).toBe(403);
  });

  test("without WhatsApp configured the routes are 404", async () => {
    const t = await testApp({
      env: {
        WHATSAPP_APP_SECRET: "",
        WHATSAPP_VERIFY_TOKEN: "",
        WHATSAPP_ACCESS_TOKEN: "",
        WHATSAPP_PHONE_NUMBER_ID: "",
        WHATSAPP_TEMPLATE_NAME: "",
      },
    });
    expect((await t.call("GET", "/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1")).status).toBe(404);
    expect((await post(t, {})).status).toBe(404);
  });
});

describe("webhook signature", () => {
  test("a missing, wrong or malformed signature is 401 and changes nothing", async () => {
    const t = await testApp();
    const { wamid } = await challengeStatus(t, PHONES[0] as string);
    const payload = statusPayload(wamid, "delivered");
    const body = JSON.stringify(payload);
    expect((await post(t, body, null)).status).toBe(401);
    expect((await post(t, body, sign(body, "another-secret"))).status).toBe(401);
    expect((await post(t, body, "sha256=zz")).status).toBe(401);
    expect((await post(t, body, createHmac("sha256", SECRET).update(body).digest("hex"))).status).toBe(401);
    // A signature over a different body does not carry over.
    expect((await post(t, body, sign(`${body} `))).status).toBe(401);
    expect(statusOf(t, wamid).delivery_status).toBe("sent");
  });

  test("a good signature is always 200, even for junk", async () => {
    const t = await testApp();
    expect((await post(t, "not json")).status).toBe(200);
    expect((await post(t, {})).status).toBe(200);
    expect((await post(t, { entry: [{ changes: [{ value: { statuses: [{ id: 5 }, null] } }] }] })).status).toBe(200);
    expect((await post(t, { entry: [null, { changes: [null, { value: { messages: [null, 7] } }] }] })).status).toBe(200);
    expect((await post(t, statusPayload("wamid.unknown", "delivered"))).status).toBe(200);
  });

  test("an update that could not be stored is a 500, so Meta sends it again", async () => {
    const t = await testApp();
    const { wamid } = await challengeStatus(t, PHONES[0] as string);
    t.db.exec("CREATE TRIGGER stuck BEFORE UPDATE ON otp_challenge BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    expect((await post(t, statusPayload(wamid, "delivered"))).status).toBe(500);
    t.db.exec("DROP TRIGGER stuck");
    expect((await post(t, statusPayload(wamid, "delivered"))).status).toBe(200);
    expect(statusOf(t, wamid).delivery_status).toBe("delivered");
  });
});

describe("delivery status", () => {
  test("sent, delivered and read move forward and never back", async () => {
    const t = await testApp();
    const { wamid } = await challengeStatus(t, PHONES[0] as string);
    await post(t, statusPayload(wamid, "delivered"));
    expect(statusOf(t, wamid).delivery_status).toBe("delivered");
    await post(t, statusPayload(wamid, "sent"));
    expect(statusOf(t, wamid).delivery_status).toBe("delivered");
    await post(t, statusPayload(wamid, "read"));
    expect(statusOf(t, wamid).delivery_status).toBe("read");
  });

  test("a status that arrives before the send answer is kept and applied when the message id is recorded", async () => {
    const t = await testApp();
    // The fake sender numbers its messages, so the first one will be wamid.fake.1.
    expect((await post(t, statusPayload("wamid.fake.1", "delivered"))).status).toBe(200);
    const { wamid, status } = await challengeStatus(t, PHONES[0] as string);
    expect(wamid).toBe("wamid.fake.1");
    expect(status).toBe("delivered");
    // Applied once, then gone: nothing is left to apply to a later row.
    expect(t.db.query("SELECT COUNT(*) AS n FROM otp_early_status").get()).toEqual({ n: 0 });
  });

  test("a failure records its error code", async () => {
    const t = await testApp();
    const { wamid } = await challengeStatus(t, PHONES[0] as string);
    await post(t, statusPayload(wamid, "failed", 131000));
    expect(statusOf(t, wamid)).toEqual({ delivery_status: "failed", delivery_error_code: "131000" });
  });

  test("131026 becomes undeliverable, which the status route reports as failed", async () => {
    const t = await testApp();
    const { id, wamid } = await challengeStatus(t, PHONES[0] as string);
    await post(t, statusPayload(wamid, "failed", 131026));
    expect(statusOf(t, wamid)).toEqual({ delivery_status: "undeliverable", delivery_error_code: "131026" });
    const response = await t.call("GET", `/auth/otp/${id}`);
    // The poll says only failed: which numbers have WhatsApp is not the caller's to learn.
    expect(((await response.json()) as { deliveryStatus: string }).deliveryStatus).toBe("failed");
    expect(t.alerts.sent).toHaveLength(0);
  });

  test("the fake sender can report an undeliverable number at send time", async () => {
    const t = await testApp();
    t.sender.undeliverablePhones.add(PHONES[1] as string);
    const { status, error } = await challengeStatus(t, PHONES[1] as string);
    expect(status).toBe("undeliverable");
    expect(error).toBe("131026");
  });

  test("131042 in a webhook alerts the operator", async () => {
    const t = await testApp();
    const { wamid } = await challengeStatus(t, PHONES[0] as string);
    await post(t, statusPayload(wamid, "failed", 131042));
    expect(t.alerts.sent.map((a) => a.kind)).toContain("whatsapp_131042");
  });
});

describe("didn't request this code", () => {
  let inbound = 0;
  /** The button reply as Meta sends it: its own message id, and in `context` the id of the code message the button was on. */
  const buttonPayload = (digits: string, contextId: string | null, payload = DID_NOT_REQUEST_PAYLOAD, id = `wamid.in.${++inbound}`) => ({
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  from: digits,
                  id,
                  type: "button",
                  ...(contextId === null ? {} : { context: { id: contextId } }),
                  button: { payload, text: "I did not request this" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const lastWamid = (t: TestApp) => t.sender.sent.at(-1)?.wamid as string;
  const blocked = async (t: TestApp, phone: string) => {
    const before = t.sender.sent.length;
    t.clock.advance(31 * 1000);
    await t.call("POST", "/auth/otp", { body: { phone, purpose: "sign_in" } });
    return t.sender.sent.length === before;
  };

  test("the button voids the open code and blocks the number for 24 hours", async () => {
    const t = await testApp();
    const phone = PHONES[0] as string;
    const { id, wamid } = await challengeStatus(t, phone);
    const code = t.sender.lastCode(phone) as string;
    expect((await post(t, buttonPayload(phone.slice(1), wamid))).status).toBe(200);
    const voided = t.db.query("SELECT voided_at FROM otp_challenge WHERE id = ?").get(id) as { voided_at: string | null };
    expect(voided.voided_at).not.toBeNull();
    const verify = await t.call("POST", "/auth/otp/verify", { body: { challengeId: id, phone, code, noticeVersion: "2026-10-26" } });
    expect(verify.status).toBe(400);
    const sent = t.sender.sent.length;
    // The blocked number gets the usual answer and no message.
    t.clock.advance(31 * 1000);
    expect((await t.call("POST", "/auth/otp", { body: { phone, purpose: "sign_in" } })).status).toBe(200);
    expect(t.sender.sent).toHaveLength(sent);
    // Other numbers are fine, and the block ends after 24 hours.
    expect((await t.call("POST", "/auth/otp", { body: { phone: PHONES[1], purpose: "sign_in" } })).status).toBe(200);
    t.clock.advance(24 * 60 * 60 * 1000 + 1000);
    expect((await t.call("POST", "/auth/otp", { body: { phone, purpose: "sign_in" } })).status).toBe(200);
    expect(t.sender.sent).toHaveLength(sent + 2);
  });

  test("the button on a delete code signs the member out everywhere; on a sign-in code it does not", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const other = await memberSession(t, 1);
    const open = (id: string) =>
      t.db.query("SELECT COUNT(*) AS n FROM auth_session WHERE member_id = ? AND revoked_at IS NULL").get(id) as { n: number };
    // A sign-in code that was not requested leaves the sessions alone.
    await t.call("POST", "/auth/otp", { body: { phone: other.phone, purpose: "sign_in" } });
    await post(t, buttonPayload(other.phone.slice(1), lastWamid(t)));
    expect(open(other.memberId).n).toBeGreaterThan(0);
    expect((await t.call("GET", "/me", { token: other.token })).status).toBe(200);
    // A delete code that was not requested means the session is not the owner's: sign it out.
    expect((await t.call("POST", "/me/delete-code", { token: who.token })).status).toBe(200);
    expect(open(who.memberId).n).toBeGreaterThan(0);
    await post(t, buttonPayload(who.phone.slice(1), lastWamid(t)));
    expect(open(who.memberId).n).toBe(0);
    expect((await t.call("GET", "/me", { token: who.token })).status).toBe(401);
  });

  test("other buttons and odd senders are ignored", async () => {
    const t = await testApp();
    const phone = PHONES[0] as string;
    await challengeStatus(t, phone);
    await post(t, buttonPayload(phone.slice(1), lastWamid(t), "SOMETHING_ELSE"));
    await post(t, buttonPayload("abc", lastWamid(t)));
    expect(await blocked(t, phone)).toBe(false);
  });

  test("a button must answer this number's own code message: no context, another number's message or an unknown one is ignored", async () => {
    const t = await testApp();
    const phone = PHONES[0] as string;
    const { wamid: mine } = await challengeStatus(t, phone);
    const { wamid: theirs } = await challengeStatus(t, PHONES[1] as string);
    for (const context of [null, theirs, "wamid.unknown"]) await post(t, buttonPayload(phone.slice(1), context));
    expect(await blocked(t, phone)).toBe(false);
    await post(t, buttonPayload(phone.slice(1), mine));
    expect(await blocked(t, phone)).toBe(true);
  });

  test("a button on a code sent more than a day ago is stale and ignored", async () => {
    const t = await testApp();
    const phone = PHONES[0] as string;
    const { wamid } = await challengeStatus(t, phone);
    t.clock.advance(t.app.config.tunables.otp.notRequestedBlockHours * 60 * 60 * 1000 + 1000);
    await post(t, buttonPayload(phone.slice(1), wamid));
    expect(await blocked(t, phone)).toBe(false);
  });

  test("the same button event delivered twice acts once", async () => {
    const t = await testApp();
    const phone = PHONES[0] as string;
    const { wamid } = await challengeStatus(t, phone);
    const event = buttonPayload(phone.slice(1), wamid, DID_NOT_REQUEST_PAYLOAD, "wamid.in.once");
    await post(t, event);
    expect(await blocked(t, phone)).toBe(true);
    // The operator lifts the block; Meta then delivers the same event again, which must not put it back.
    t.db.query("DELETE FROM rate_bucket WHERE bucket_key = ?").run(rateKey(t.app.config.otpPepper, "notrequested", phone));
    expect((await post(t, event)).status).toBe(200);
    expect(await blocked(t, phone)).toBe(false);
  });
});
