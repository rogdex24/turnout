import Expo, { type ExpoPushMessage, type ExpoPushReceipt, type ExpoPushTicket } from "expo-server-sdk";
import { withTimeout } from "../../utils/http.js";
import type { PushMessage, PushReceiptResult, PushSender, PushSendResult } from "./push.js";

const GONE = "DeviceNotRegistered";

/** An Expo send ticket as a result. An error ticket carries Expo's error name and nothing from the message. */
export function ticketResult(ticket: ExpoPushTicket | undefined): PushSendResult {
  if (ticket === undefined) return { ok: false, errorCode: "no_ticket", gone: false };
  if (ticket.status === "ok") return { ok: true, ticketId: ticket.id };
  const errorCode = ticket.details?.error ?? "ExpoError";
  return { ok: false, errorCode, gone: errorCode === GONE };
}

/** An Expo receipt as a result. */
export function receiptResult(receipt: ExpoPushReceipt): PushReceiptResult {
  if (receipt.status === "ok") return { ok: true };
  const errorCode = receipt.details?.error ?? "ExpoError";
  return { ok: false, errorCode, gone: errorCode === GONE };
}

/**
 * One message as Expo takes it. A group key is the Android `tag`, so a newer thread push replaces the one on screen (the text is
 * the same), and the iOS `threadId`, so iOS stacks them.
 */
export function wireMessage(m: PushMessage): ExpoPushMessage {
  return {
    to: m.token,
    title: m.title,
    body: m.body,
    data: { ...m.data },
    ttl: m.ttlSeconds,
    priority: "high",
    sound: "default",
    channelId: m.channelId,
    ...(m.groupKey === null ? {} : { tag: m.groupKey, threadId: m.groupKey }),
  };
}

/**
 * Sends through Expo's push service (https://docs.expo.dev/push-notifications/sending-notifications/). Messages go out in the
 * chunks the SDK sizes, and each message's ticket is matched back by position. A chunk that fails or times out answers
 * `send_failed` for its own messages only, so the tickets of the chunks before it are kept; the send throws only when no chunk got
 * through. The access token is optional: it is needed only when the Expo project turns on enhanced push security.
 */
export function expoPushSender(accessToken: string | null, timeoutMs = 15_000): PushSender {
  const client = new Expo(accessToken === null ? {} : { accessToken });
  return {
    async send(messages) {
      const results: PushSendResult[] = [];
      const wire = messages.map(wireMessage);
      let failure: unknown = null;
      let reached = false;
      for (const chunk of client.chunkPushNotifications(wire)) {
        try {
          const tickets = await withTimeout(client.sendPushNotificationsAsync(chunk), timeoutMs);
          reached = true;
          for (let index = 0; index < chunk.length; index += 1) results.push(ticketResult(tickets[index]));
        } catch (error) {
          failure = error;
          for (let index = 0; index < chunk.length; index += 1) results.push({ ok: false, errorCode: "send_failed", gone: false });
        }
      }
      if (!reached && failure !== null) throw failure;
      return results;
    },
    async receipts(ticketIds) {
      const out = new Map<string, PushReceiptResult>();
      for (const chunk of client.chunkPushNotificationReceiptIds([...ticketIds])) {
        const found = await withTimeout(client.getPushNotificationReceiptsAsync(chunk), timeoutMs);
        for (const [id, receipt] of Object.entries(found)) out.set(id, receiptResult(receipt));
      }
      return out;
    },
  };
}
