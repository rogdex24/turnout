import { createHmac, timingSafeEqual } from "node:crypto";
import { phoneFromWhatsApp } from "../../social/model/phone.js";
import { applyDeliveryStatus, type WebhookStatus } from "../../social/otpChallenges.js";
import type { Route } from "../context.js";
import { AppError, notFound } from "../errors.js";
import { readBytes } from "../http.js";
import { handleNotRequested, type NotRequestedReply } from "../otp.js";

/** What Meta posts is small; anything bigger is not from Meta. */
const MAX_WEBHOOK_BYTES = 1024 * 1024;

export const DID_NOT_REQUEST_PAYLOAD = "DID_NOT_REQUEST_CODE";

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** `X-Hub-Signature-256: sha256=<hex>` over the raw body, keyed with the app secret. */
export function validSignature(appSecret: string, body: Uint8Array, header: string | null): boolean {
  if (header === null || !header.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(body).digest("hex");
  return sameText(header.slice("sha256=".length), expected);
}

const STATUS_MAP = { sent: "sent", delivered: "delivered", read: "read", failed: "failed" } as const;

interface WebhookUpdates {
  statuses: { wamid: string; status: WebhookStatus; errorCode: string | null }[];
  replies: NotRequestedReply[];
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** What the body says, with anything malformed or unknown left out. Never throws: a bad body has nothing to store. */
export function readWebhook(body: Uint8Array): WebhookUpdates {
  const updates: WebhookUpdates = { statuses: [], replies: [] };
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return updates;
  }
  for (const entry of list(record(payload)?.entry)) {
    for (const change of list(record(entry)?.changes)) {
      const value = record(record(change)?.value);
      for (const raw of list(value?.statuses)) {
        const update = record(raw);
        if (typeof update?.id !== "string" || typeof update.status !== "string") continue;
        const code = list(update.errors)
          .map((error) => record(error)?.code)
          .find((candidate) => typeof candidate === "number" || typeof candidate === "string");
        const errorCode = code === undefined ? null : String(code);
        // 131026: the number cannot receive WhatsApp messages. It is not a send failure; the app shows its own message for it.
        const status = Object.hasOwn(STATUS_MAP, update.status) ? STATUS_MAP[update.status as keyof typeof STATUS_MAP] : undefined;
        const mapped = errorCode === "131026" ? "undeliverable" : status;
        if (mapped !== undefined) updates.statuses.push({ wamid: update.id, status: mapped, errorCode });
      }
      for (const raw of list(value?.messages)) {
        const message = record(raw);
        const contextId = record(message?.context)?.id;
        if (
          record(message?.button)?.payload !== DID_NOT_REQUEST_PAYLOAD ||
          typeof message?.id !== "string" ||
          typeof contextId !== "string" ||
          typeof message.from !== "string" ||
          !/^\d{6,15}$/.test(message.from)
        )
          continue;
        updates.replies.push({ messageId: message.id, phone: phoneFromWhatsApp(message.from), contextId });
      }
    }
  }
  return updates;
}

export const whatsappWebhookRoutes: Route[] = [
  {
    // Meta's one-time check when the webhook is set up.
    method: "GET",
    pattern: "/webhooks/whatsapp",
    auth: "none",
    handler: ({ app, url }) => {
      const whatsapp = app.config.whatsapp;
      if (whatsapp === null) throw notFound();
      const token = url.searchParams.get("hub.verify_token");
      const challenge = url.searchParams.get("hub.challenge");
      if (
        url.searchParams.get("hub.mode") !== "subscribe" ||
        token === null ||
        challenge === null ||
        !sameText(token, whatsapp.verifyToken)
      ) {
        throw new AppError(403, "unauthorized", "forbidden");
      }
      return new Response(challenge, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    },
  },
  {
    method: "POST",
    pattern: "/webhooks/whatsapp",
    auth: "none",
    handler: async ({ app, request, now }) => {
      const whatsapp = app.config.whatsapp;
      if (whatsapp === null) throw notFound();
      const body = await readBytes(request, MAX_WEBHOOK_BYTES);
      if (!validSignature(whatsapp.appSecret, body, request.headers.get("x-hub-signature-256")))
        throw new AppError(401, "unauthorized", "bad signature");
      // A body that is not JSON or not the shape we expect has nothing to store, so it gets a 200 and Meta does not retry it. The
      // body is read for what it says and never stored or logged.
      const updates = readWebhook(body);
      // Everything is stored in one transaction. If that fails the answer is a 500, and Meta sends the update again.
      app.db
        .transaction(() => {
          for (const update of updates.statuses) applyDeliveryStatus(app.db, update.wamid, update.status, update.errorCode, now);
          for (const reply of updates.replies) handleNotRequested(app, reply, now);
        })
        .immediate();
      if (updates.statuses.some((update) => update.errorCode === "131042")) {
        await app.alerts.notify(
          "whatsapp_131042",
          "WhatsApp reported a billing problem (131042). Check the WhatsApp Business payment method.",
        );
      }
      return new Response("ok", { headers: { "content-type": "text/plain; charset=utf-8" } });
    },
  },
];
