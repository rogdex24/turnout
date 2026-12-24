/** Removes what must never leave the phone from a piece of text or a URL: phone numbers, emails, tokens and queries. The app runs it before anything is sent, the server again on what people typed. */

// Digits of any script, and any dash: \p{Nd}, \p{Pd} and the minus sign. Hermes and Bun both read these.
const PHONE_RUN = /(?<![\p{L}\p{Nd}_.])[+(]?\p{Nd}[\p{Nd}\s().\p{Pd}\u2212]{5,}\p{Nd}(?![\p{L}\p{Nd}_])/gu;
/** Ten or more digits with no letter between them, also with letters joined to either end. */
const LONG_NUMBER = /[+(]?\p{Nd}(?:[^\p{L}\p{Nd}]{0,3}\p{Nd}){9,}/gu;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// \uFF20 is the wide @ of some keyboards. A package path (`name@1.2.3/`) has no letters after its last dot, so it stays.
const EMAIL = /[\p{L}\p{M}\p{Nd}._%+'&-]+[@\uFF20][\p{L}\p{M}\p{Nd}.-]+\.[\p{L}\p{M}]{2,}/gu;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const URL_IN_TEXT = /https?:\/\/[^\s"'<>)]+/gi;
const URL_PARTS = /^(https?:\/\/)(?:[^@/?#]*@)?([^/?#]*)([^?#]*)/i;
const TOKEN_SEGMENT = /^[A-Za-z0-9_-]{20,}$/;

/** A URL with no credentials, no query, no fragment, and any path segment that looks like a token replaced. */
export function scrubUrl(url: string): string {
  const parts = URL_PARTS.exec(url);
  if (parts === null) return url.split(/[?#]/)[0] ?? "";
  const [, scheme, host, path] = parts;
  const safePath = (path ?? "")
    .split("/")
    .map((segment) => (TOKEN_SEGMENT.test(segment) ? "[token]" : segment))
    .join("/");
  return `${scheme}${host}${safePath}`;
}

function digitCount(text: string): number {
  return text.replace(/\P{Nd}/gu, "").length;
}

export function scrubText(text: string): string {
  return text
    .replace(URL_IN_TEXT, (url) => scrubUrl(url))
    .replace(EMAIL, "[email]")
    .replace(BEARER, "Bearer [token]")
    .replace(PHONE_RUN, (run) => (digitCount(run) >= 7 && !ISO_DATE.test(run.trim()) ? "[phone]" : run));
}

/**
 * For what a person typed into search, which is kept as text: `scrubText`, then any long number left. Too strict for the rest, where
 * an id can hold ten digits. In this order, so an email address with a number in it goes whole.
 */
export function scrubTyped(text: string): string {
  return scrubText(text).replace(LONG_NUMBER, "[phone]");
}
