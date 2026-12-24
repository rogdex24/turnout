import { parsePhoneNumberFromString } from "libphonenumber-js/mobile";

const E164 = /^\+[1-9]\d{6,14}$/;
/** The +1 555-01xx numbers are fiction: the test phones and the store reviewer. They look valid, so only the allowlist lets one in. */
const FICTIONAL = /^\+1\d{3}55501\d{2}$/;

/**
 * The number as E.164, or null when it may not sign in. A bare number is read as Indian (10 digits, with 0 or 91 in front); a mobile
 * number of any other country is accepted when it is written with + and its country code. One phone has one spelling here, so limits,
 * bans and members, which are keyed by it, cannot be walked around by writing the number another way.
 */
export function normalizePhone(raw: string, allowlist: readonly string[] = []): string | null {
  const compact = raw.trim().replace(/[\s\-().]/g, "");
  if (E164.test(compact) && allowlist.includes(compact)) return compact;
  const parsed = parsePhoneNumberFromString(raw.trim(), "IN");
  if (parsed === undefined || parsed.country === undefined || !parsed.isValid() || parsed.getType() !== "MOBILE") return null;
  return FICTIONAL.test(parsed.number) ? null : parsed.number;
}

/**
 * The number WhatsApp puts on a reply, as `normalizePhone` stores it. WhatsApp keeps two old spellings: a 1 after Mexico's 52, and
 * Brazilian mobiles without their ninth digit.
 */
export function phoneFromWhatsApp(digits: string): string {
  return `+${digits.replace(/^521(?=\d{10}$)/, "52").replace(/^(55\d{2})(?=\d{8}$)/, (area) => `${area}9`)}`;
}

/** The last four digits, for "signed in as ...1234" on the Settings screen. */
export function phoneLast4(e164: string): string {
  return e164.slice(-4);
}
