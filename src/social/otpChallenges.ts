import type { Database } from "bun:sqlite";
import { addDays } from "./dates.js";

export type DeliveryStatus = "pending" | "sent" | "delivered" | "read" | "failed" | "undeliverable" | "reviewer";

export interface ChallengeRow {
  id: string;
  phone_hash: string;
  purpose: "sign_in" | "delete_account";
  code_hmac: string;
  attempts: number;
  created_at: string;
  expires_at: string;
  consumed_at: string | null;
  voided_at: string | null;
  wamid: string | null;
  delivery_status: DeliveryStatus;
  delivery_error_code: string | null;
}

export function getChallenge(db: Database, id: string): ChallengeRow | null {
  return db.query("SELECT * FROM otp_challenge WHERE id = ?").get(id) as ChallengeRow | null;
}

/** The challenge whose code went out in this WhatsApp message. */
export function getChallengeByWamid(db: Database, wamid: string): ChallengeRow | null {
  return db.query("SELECT * FROM otp_challenge WHERE wamid = ?").get(wamid) as ChallengeRow | null;
}

/** The newest code for this number that has not been used or voided, whatever its purpose. */
export function latestOpenChallenge(db: Database, phoneHash: string): ChallengeRow | null {
  return db
    .query(
      "SELECT * FROM otp_challenge WHERE phone_hash = ? AND consumed_at IS NULL AND voided_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 1",
    )
    .get(phoneHash) as ChallengeRow | null;
}

/** Open codes for this number stop working: every one, or every one but `keepId` (the code that was just sent). */
export function voidOpenChallenges(db: Database, phoneHash: string, now: Date, keepId: string | null = null): number {
  return db
    .query("UPDATE otp_challenge SET voided_at = ? WHERE phone_hash = ? AND id IS NOT ? AND consumed_at IS NULL AND voided_at IS NULL")
    .run(now.toISOString(), phoneHash, keepId).changes;
}

export function insertChallenge(
  db: Database,
  input: {
    id: string;
    phoneHash: string;
    purpose: ChallengeRow["purpose"];
    codeHmac: string;
    now: Date;
    expiresAt: Date;
    deliveryStatus: DeliveryStatus;
  },
): void {
  db.query(
    "INSERT INTO otp_challenge (id, phone_hash, purpose, code_hmac, created_at, expires_at, delivery_status) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(
    input.id,
    input.phoneHash,
    input.purpose,
    input.codeHmac,
    input.now.toISOString(),
    input.expiresAt.toISOString(),
    input.deliveryStatus,
  );
}

/**
 * Records the sender's answer. A webhook that got there first (status already past `pending`) is not overwritten, and one that came
 * before this message id was known, kept in `otp_early_status`, is applied now.
 */
export function recordSent(db: Database, id: string, wamid: string, status: "sent" | "undeliverable", errorCode: string | null): void {
  db.query(
    `UPDATE otp_challenge SET wamid = ?,
       delivery_status = CASE WHEN delivery_status = 'pending' THEN ? ELSE delivery_status END,
       delivery_error_code = COALESCE(?, delivery_error_code)
     WHERE id = ?`,
  ).run(wamid, status, errorCode, id);
  const early = db.query("SELECT delivery_status, delivery_error_code FROM otp_early_status WHERE wamid = ?").get(wamid) as {
    delivery_status: WebhookStatus;
    delivery_error_code: string | null;
  } | null;
  if (early === null) return;
  db.query("DELETE FROM otp_early_status WHERE wamid = ?").run(wamid);
  raiseStatus(db, wamid, early.delivery_status, early.delivery_error_code);
}

/** The send failed: no message went out, and the code must not be usable. */
export function recordSendFailed(db: Database, id: string, errorCode: string | null, now: Date): void {
  db.query(
    "UPDATE otp_challenge SET delivery_status = 'failed', delivery_error_code = ?, voided_at = COALESCE(voided_at, ?) WHERE id = ?",
  ).run(errorCode, now.toISOString(), id);
}

/** How far a delivery status has got. A late `sent` must not undo a `delivered`. */
const RANK: Record<DeliveryStatus, number> = { pending: 0, sent: 1, delivered: 2, read: 3, failed: 4, undeliverable: 4, reviewer: 5 };

export type WebhookStatus = Exclude<DeliveryStatus, "pending" | "reviewer">;

/** Moves the challenge sent in this message up to `status`, never back. Returns false when no challenge has this message id. */
function raiseStatus(db: Database, wamid: string, status: WebhookStatus, errorCode: string | null): boolean {
  const row = db.query("SELECT id, delivery_status FROM otp_challenge WHERE wamid = ?").get(wamid) as {
    id: string;
    delivery_status: DeliveryStatus;
  } | null;
  if (row === null) return false;
  if (RANK[status] > RANK[row.delivery_status]) {
    db.query("UPDATE otp_challenge SET delivery_status = ?, delivery_error_code = COALESCE(?, delivery_error_code) WHERE id = ?").run(
      status,
      errorCode,
      row.id,
    );
  }
  return true;
}

/**
 * Applies a delivery update from the webhook by message id. Meta can report a status before the send's own answer has named the
 * message; that one is kept (the furthest status per message) until `recordSent` claims it. Returns true when a row was found.
 */
export function applyDeliveryStatus(db: Database, wamid: string, status: WebhookStatus, errorCode: string | null, now: Date): boolean {
  if (raiseStatus(db, wamid, status, errorCode)) return true;
  db.query("DELETE FROM otp_early_status WHERE received_at < ?").run(addDays(now, -1).toISOString());
  const early = db.query("SELECT delivery_status FROM otp_early_status WHERE wamid = ?").get(wamid) as {
    delivery_status: WebhookStatus;
  } | null;
  if (early === null || RANK[status] > RANK[early.delivery_status]) {
    db.query(
      `INSERT INTO otp_early_status (wamid, delivery_status, delivery_error_code, received_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (wamid) DO UPDATE SET delivery_status = excluded.delivery_status,
         delivery_error_code = COALESCE(excluded.delivery_error_code, delivery_error_code)`,
    ).run(wamid, status, errorCode, now.toISOString());
  }
  return false;
}
