import type { Database } from "bun:sqlite";
import { NOTICE_KINDS } from "@turnout/contract/app/notices";
import { hasColumn } from "../utils/db.js";

export const MEMBER_STATUSES = ["active", "suspended", "stopped", "banned", "deleted"] as const;
export const OTP_PURPOSES = ["sign_in", "delete_account"] as const;
/** `pending` and `reviewer` never leave the server: the API reports them as `sent` and `delivered`. */
export const DELIVERY_STATUSES = ["pending", "sent", "delivered", "read", "failed", "undeliverable", "reviewer"] as const;
export const CONSENT_PURPOSES = ["service"] as const;
export const NOTICE_PUSH_STATES = ["pending", "sending", "sent", "stale", "no_device", "not_sent"] as const;
export const PUSH_DELIVERY_STATUSES = ["ticketed", "delivered", "failed", "device_gone"] as const;
export const DEVICE_PLATFORMS = ["android", "ios"] as const;
export const BAN_REASONS = ["report_upheld", "downvote_stop", "operator"] as const;

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(", ");

const BANS_SQL = `-- No user id: a keyed hash of the phone number only, for banned and stopped people.
CREATE TABLE IF NOT EXISTS ban_list (
  phone_hash TEXT PRIMARY KEY,
  reason TEXT NOT NULL CHECK (reason IN (${list(BAN_REASONS)})),
  created_at TEXT NOT NULL
) WITHOUT ROWID;

-- One row: a keyed fingerprint of BAN_PEPPER, written when the app starts, so the admin can tell it was given the same value.
CREATE TABLE IF NOT EXISTS ban_pepper_check (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  fingerprint TEXT NOT NULL,
  written_at TEXT NOT NULL
);
`;

const M3_SQL = `-- M3: devices, notices and the ticker's bookkeeping.
CREATE TABLE IF NOT EXISTS device (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  -- The session that registered it, so sign-out can remove it. Moves to the new session on a refresh.
  session_id TEXT REFERENCES auth_session(id) ON DELETE SET NULL,
  expo_token TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL CHECK (platform IN (${list(DEVICE_PLATFORMS)})),
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  disabled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_device_member ON device(member_id);
CREATE INDEX IF NOT EXISTS idx_device_session ON device(session_id);
-- A session that is deleted (the sweep, an erase) takes its device with it, so no push token outlives the sign-in it came from.
CREATE TRIGGER IF NOT EXISTS device_goes_with_session BEFORE DELETE ON auth_session
BEGIN
  DELETE FROM device WHERE session_id = OLD.id;
END;

-- Ids are ULIDs, so id order is time order and GET /notices?after= pages on it.
CREATE TABLE IF NOT EXISTS notice (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN (${list(NOTICE_KINDS)})),
  -- Go-together's plan and group. No live kind sets them; the app's notice shape still carries them.
  plan_id TEXT,
  group_id TEXT,
  -- Inserted in the same transaction as the change it reports; a second insert for the same milestone is ignored.
  dedupe_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  read_at TEXT,
  -- After this instant the notice is listed but no longer pushed.
  stale_after TEXT NOT NULL,
  push_state TEXT NOT NULL DEFAULT 'pending' CHECK (push_state IN (${list(NOTICE_PUSH_STATES)})),
  -- Also the claim's token: a pass records or releases only the claim it made.
  claimed_at TEXT,
  pushed_at TEXT,
  -- A push that got no ticket waits until then before the next try.
  retry_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_notice_member ON notice(member_id, id);
CREATE INDEX IF NOT EXISTS idx_notice_push ON notice(push_state, created_at);
-- Housekeeping deletes old notices and deliveries on every tick.
CREATE INDEX IF NOT EXISTS idx_notice_created ON notice(created_at);

CREATE TABLE IF NOT EXISTS push_delivery (
  id TEXT PRIMARY KEY,
  notice_id TEXT NOT NULL REFERENCES notice(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES device(id) ON DELETE CASCADE,
  expo_ticket_id TEXT,
  status TEXT NOT NULL CHECK (status IN (${list(PUSH_DELIVERY_STATUSES)})),
  error_code TEXT,
  created_at TEXT NOT NULL,
  receipt_checked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_push_delivery_notice ON push_delivery(notice_id);
CREATE INDEX IF NOT EXISTS idx_push_delivery_receipt ON push_delivery(status, created_at);
CREATE INDEX IF NOT EXISTS idx_push_delivery_created ON push_delivery(created_at);

-- Every write the operator makes. subject_id is a member, event, reel or notice id; detail holds codes, never free text about a person.
CREATE TABLE IF NOT EXISTS operator_action (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_operator_action_subject ON operator_action(subject_type, subject_id);
CREATE INDEX IF NOT EXISTS idx_operator_action_created ON operator_action(created_at);

-- One row: which process runs the ticker now and when it last finished a pass.
CREATE TABLE IF NOT EXISTS scheduler_lease (
  name TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_tick_at TEXT
);

-- When each ticker step last succeeded and last failed, for the health check.
CREATE TABLE IF NOT EXISTS ticker_step (
  step TEXT PRIMARY KEY,
  ok_at TEXT,
  failed_at TEXT
);

-- An operator alert that has been sent, so a milestone alerts once however many ticks see it.
CREATE TABLE IF NOT EXISTS alert_sent (
  alert_key TEXT PRIMARY KEY,
  sent_at TEXT NOT NULL
);
`;

/**
 * The people tables. All times are ISO UTC text. Foreign keys are enforced (openDb turns them on), so a row can
 * never point at a member that is gone: erasing a member reduces `member` to a tombstone and deletes the rest.
 */
const REELS_SQL = `-- Reels: short videos that already live on Instagram, each about one show. The server keeps only the link's shortcode, never a video.
CREATE TABLE IF NOT EXISTS reel (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES event(id),
  source TEXT NOT NULL CHECK (source IN ('instagram')),
  shortcode TEXT NOT NULL,
  created_at TEXT NOT NULL,
  unpublished_at TEXT, -- set by the operator: the reel leaves the feed and cannot be saved
  UNIQUE (source, shortcode)
);
CREATE INDEX IF NOT EXISTS idx_reel_event ON reel(event_id);

-- A member's like on a reel, kept as a save.
CREATE TABLE IF NOT EXISTS reel_save (
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  reel_id TEXT NOT NULL REFERENCES reel(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (member_id, reel_id)
) WITHOUT ROWID;
`;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS member (
  id TEXT PRIMARY KEY,
  phone_e164 TEXT UNIQUE CHECK (phone_e164 IS NULL OR phone_e164 GLOB '+[0-9]*'),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN (${list(MEMBER_STATUSES)})),
  status_reason TEXT,
  phone_verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  -- When an operator last reinstated the member. The stop rule counts only downvotes given after it. Kept here, not read from
  -- operator_action, because those rows are purged after a year and the baseline must not go with them.
  stop_baseline_at TEXT,
  -- Only a tombstone has no phone.
  CHECK (status = 'deleted' OR phone_e164 IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS auth_session (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  refresh_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  -- Set when this row's refresh token was exchanged for a new one. Presenting it again is reuse.
  replaced_by TEXT REFERENCES auth_session(id) ON DELETE SET NULL,
  replaced_at TEXT,
  -- Set once, the first time an access token from this session is accepted. A used replacement closes the refresh grace.
  used_at TEXT,
  -- When the sign-in that started this refresh chain happened. Rotation carries it, and the chain ends a fixed time after it.
  chain_started_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_auth_session_member ON auth_session(member_id);
CREATE INDEX IF NOT EXISTS idx_auth_session_expires ON auth_session(expires_at);

CREATE TABLE IF NOT EXISTS otp_challenge (
  id TEXT PRIMARY KEY,
  -- HMAC of the phone: the number itself is never stored here.
  phone_hash TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN (${list(OTP_PURPOSES)})),
  -- HMAC(OTP_PEPPER, id + code): the code itself is never stored.
  code_hmac TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  voided_at TEXT,
  wamid TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (delivery_status IN (${list(DELIVERY_STATUSES)})),
  delivery_error_code TEXT
);
CREATE INDEX IF NOT EXISTS idx_otp_challenge_phone ON otp_challenge(phone_hash, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_otp_challenge_wamid ON otp_challenge(wamid) WHERE wamid IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_otp_challenge_expires ON otp_challenge(expires_at);

-- A delivery status that came before the send's answer named its message. Applied and deleted when the message id is recorded;
-- one nobody claims is dropped after a day.
CREATE TABLE IF NOT EXISTS otp_early_status (
  wamid TEXT PRIMARY KEY,
  delivery_status TEXT NOT NULL CHECK (delivery_status IN ('sent', 'delivered', 'read', 'failed', 'undeliverable')),
  delivery_error_code TEXT,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profile (
  member_id TEXT PRIMARY KEY REFERENCES member(id) ON DELETE CASCADE,
  first_name TEXT CHECK (first_name IS NULL OR length(first_name) BETWEEN 1 AND 40),
  gender TEXT CHECK (gender IS NULL OR gender IN ('woman', 'man', 'non_binary')),
  group_pref TEXT NOT NULL DEFAULT 'open' CHECK (group_pref IN ('open', 'women_only')),
  -- The key in the object store. Never put in a response: the app gets a signed link.
  photo_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- No cascade: the row outlives the member, under a tombstone id, for a year after the account ends.
CREATE TABLE IF NOT EXISTS consent_record (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES member(id),
  notice_version TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN (${list(CONSENT_PURPOSES)})),
  given_at TEXT NOT NULL,
  withdrawn_at TEXT,
  UNIQUE (member_id, notice_version, purpose)
);

-- Fixed-window counters. bucket_key is a keyed hash of scope and subject, never a phone or an IP.
CREATE TABLE IF NOT EXISTS rate_bucket (
  bucket_key TEXT NOT NULL,
  window_start INTEGER NOT NULL, -- epoch seconds
  window_seconds INTEGER NOT NULL CHECK (window_seconds > 0),
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (bucket_key, window_start)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_rate_bucket_window ON rate_bucket(window_start);
${M3_SQL}
${BANS_SQL}
${REELS_SQL}`;

export function migrate(db: Database): void {
  db.exec(SCHEMA_SQL);
  if (!hasColumn(db, "auth_session", "used_at")) db.exec("ALTER TABLE auth_session ADD COLUMN used_at TEXT");
  // A row from before this column has none; its chain counts from its own created_at.
  if (!hasColumn(db, "auth_session", "chain_started_at")) db.exec("ALTER TABLE auth_session ADD COLUMN chain_started_at TEXT");
  if (!hasColumn(db, "reel", "unpublished_at")) db.exec("ALTER TABLE reel ADD COLUMN unpublished_at TEXT");
  if (!hasColumn(db, "notice", "retry_at")) db.exec("ALTER TABLE notice ADD COLUMN retry_at TEXT");
}
