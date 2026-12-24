import { SECRET_KEYS, type SecretStore } from "@/api/secureStorage";

/** One code that was asked for: who it went to and when the next one may be asked for. */
export interface Challenge {
  /** The full phone number with its country code, as E.164. */
  phone: string;
  challengeId: string;
  sentAt: number;
  resendOpensAt: number;
  /** When the server stops taking a code for it. */
  expiresAt: number;
}

const PHONE = /^\+\d{8,15}$/;

function parse(raw: string): Challenge | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { phone, challengeId, sentAt, resendOpensAt, expiresAt } = value as Record<string, unknown>;
    if (typeof phone !== "string" || !PHONE.test(phone) || typeof challengeId !== "string" || challengeId === "") return null;
    if (typeof sentAt !== "number" || typeof resendOpensAt !== "number" || typeof expiresAt !== "number") return null;
    return { phone, challengeId, sentAt, resendOpensAt, expiresAt };
  } catch {
    return null;
  }
}

/**
 * The code that was asked for outlives the app: Android can close it while the person is in WhatsApp fetching the code. Only the
 * challenge id, the number and the times are kept, in the keychain; the code itself never is.
 */
export async function saveChallenge(secure: SecretStore, challenge: Challenge): Promise<void> {
  await secure.set(SECRET_KEYS.otpChallenge, JSON.stringify(challenge));
}

/** The saved challenge while it can still be used. An expired or unreadable one is removed. */
export async function loadChallenge(secure: SecretStore, now: number): Promise<Challenge | null> {
  const raw = await secure.get(SECRET_KEYS.otpChallenge);
  if (raw === null) return null;
  const challenge = parse(raw);
  if (challenge !== null && challenge.expiresAt > now) return challenge;
  await secure.remove(SECRET_KEYS.otpChallenge);
  return null;
}

export function forgetChallenge(secure: SecretStore): Promise<void> {
  return secure.remove(SECRET_KEYS.otpChallenge);
}
