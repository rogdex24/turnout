import { hostApp } from "./hostLink.js";

/**
 * A link to a booking page or a host's site, marked as coming from Turnout, so the host sees us in their own analytics too. A link
 * that already names a source keeps it, and so does one that opens WhatsApp or Instagram, where nobody counts tags. String work only: the contract has no URL global.
 */
export function withReferral(link: string): string {
  if (/[?&]utm_source=/i.test(link) || hostApp(link) !== null) return link;
  const hash = link.indexOf("#");
  const base = hash === -1 ? link : link.slice(0, hash);
  const joiner = !base.includes("?") ? "?" : /[?&]$/.test(base) ? "" : "&";
  return `${base}${joiner}utm_source=turnout&utm_medium=referral${hash === -1 ? "" : link.slice(hash)}`;
}
