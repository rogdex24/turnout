import { type NoticeKind, type PushPayload, pushPayloadSchema } from "@turnout/contract/app/notices";
import { z } from "zod";

/**
 * What a notification tap is allowed to open. The payload names a kind, never a path, and each kind maps to a fixed route here, so
 * nothing a sender writes can open a screen that is not in this list.
 */
const HOME = "/";

/** The contract's payload shape without its `strict`: the push service adds fields of its own, which are dropped and never read. */
const readablePayload = z.object(pushPayloadSchema.shape);

/** The payload of a push or a notification response, or null when it is not one of ours. */
export function parsePushData(data: unknown): PushPayload | null {
  const parsed = readablePayload.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/**
 * The screen for a kind. Every kind the contract has today belongs to go-together, whose screens are parked (AGENTS.md, "Parked:
 * go-together"), so each one opens Home.
 */
export function routeForNotice(_kind: NoticeKind): string {
  return HOME;
}

/** The route for push data that failed to parse (a kind this build does not know, or a payload that is not ours). */
export const UNKNOWN_PUSH_ROUTE = HOME;
