export type PhoneParse = { ok: true; phone: string; national: string } | { ok: false };

export interface PhoneOptions {
  /** Dev and e2e builds also take a full +1 202 555 01xx number, because the staging server's allowlist holds the seed members. */
  allowSeedNumbers?: boolean;
}

const SEED_NUMBER = /^\+1\d{3}55501\d{2}$/;

// The zero of each run of ten Unicode decimal digits (\p{Nd}) in the Basic Multilingual Plane: Arabic-Indic, Devanagari, Bengali,
// Gurmukhi, Gujarati, Oriya, Tamil, Telugu, Kannada, Malayalam and the rest, through fullwidth. Listed rather than matched with \p{Nd},
// which Hermes compiles only when its Unicode property tables are built in.
const DIGIT_ZEROS = [
  0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xde6, 0xe50, 0xed0, 0xf20, 0x1040, 0x1090, 0x17e0,
  0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10,
];

/** Decimal digits from any script as ASCII, so a number typed on a Devanagari or Telugu keyboard reads the same. */
export function asciiDigits(input: string): string {
  return input.replace(/[\u0660-\uff19]/g, (char) => {
    const code = char.charCodeAt(0);
    const zero = DIGIT_ZEROS.find((start) => code >= start && code < start + 10);
    return zero === undefined ? char : String(code - zero);
  });
}

export function digitsOnly(input: string): string {
  return asciiDigits(input).replace(/\D/g, "");
}

/**
 * An Indian mobile number: 10 digits starting 6 to 9, typed with or without +91, 91 or a leading 0. The server does the real
 * parsing and answers `bad_phone`; this stops the obvious slips before a code is spent.
 */
export function parsePhoneInput(input: string, options: PhoneOptions = {}): PhoneParse {
  const trimmed = asciiDigits(input).trim();
  if (options.allowSeedNumbers && SEED_NUMBER.test(trimmed.replace(/[\s-]/g, ""))) {
    const phone = trimmed.replace(/[\s-]/g, "");
    return { ok: true, phone, national: phone.slice(1) };
  }
  if (/[^\d\s+()-]/.test(trimmed)) return { ok: false };
  let digits = digitsOnly(trimmed);
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) return { ok: false };
  return { ok: true, phone: `+91${digits}`, national: digits };
}

/** `+91` then the number in two groups of five, for the code screen's lead and the field as it is typed. */
export function formatIndianMobile(national: string): string {
  const digits = digitsOnly(national).slice(0, 10);
  return digits.length > 5 ? `+91 ${digits.slice(0, 5)} ${digits.slice(5)}` : `+91 ${digits}`.trim();
}
