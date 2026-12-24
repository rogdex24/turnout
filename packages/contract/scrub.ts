/** Removes what must never leave the phone from a piece of text or a URL: phone numbers, emails, tokens and queries. The app runs it before anything is sent, the server again on what people typed. */

const PHONE_RUN = /(?<![\w.])[+(]?\d[\d\s().-]{5,}\d(?![\w])/g;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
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
  return text.replace(/\D/g, "").length;
}

export function scrubText(text: string): string {
  return text
    .replace(URL_IN_TEXT, (url) => scrubUrl(url))
    .replace(EMAIL, "[email]")
    .replace(BEARER, "Bearer [token]")
    .replace(PHONE_RUN, (run) => (digitCount(run) >= 7 && !ISO_DATE.test(run.trim()) ? "[phone]" : run));
}
