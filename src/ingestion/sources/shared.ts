/** Helpers every scraper needs. Each source module used to carry its own copy. */

export type Json = Record<string, unknown>;

/** Junk filters from data-model.md 6.1: drop far-future events, clip long blurbs. */
export const MAX_DAYS_FROM_NOW = 400;
export const MAX_DESCRIPTION_LENGTH = 400;

export function asRecord(value: unknown): Json | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
}

export function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** A host's name as the source spells it, less stray spaces ("Economictimes  Times"). */
export function readHostName(value: unknown): string | null {
  return readString(value)?.replace(/\s+/g, " ") ?? null;
}

export function readNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function readBool(value: unknown): boolean {
  return value === true;
}

const NOISE_PATTERNS: RegExp[] = [/\bpresents?\b/gi, /\bin association with\b/gi, /\bpowered by\b/gi, /\bfeat\.?\b/gi, /\bft\.?\b/gi];

/**
 * An Indian phone number, with the words and signs that lead to it ("| CALL +91 ..."). `scrubText` in the contract is for text nobody
 * reads again: it leaves "[phone]" behind and takes a season ("2026-2027") for a number.
 */
const PHONE_IN_TITLE =
  /(?:\b(?:call|contact|whats ?app|phone|ph|mob|mobile)\b(?: (?:us|me|now|on|at|no))*[\s.:-]*)?(?:[\u260e\u260f\u{1f4de}\u{1f4f1}\u{1f4f2}\s]\ufe0f?)*(?<![\p{L}\p{N}])(?:(?:\+?91|0)[\s-]?)?(?:[6-9]\d{4}[\s-]?\d{5}|[6-9]\d{2}[\s-]\d{3}[\s-]\d{4}|[6-9]\d{3}[\s-]\d{3}[\s-]\d{3}|40[\s-]?\d{4}[\s-]?\d{4})(?![\p{L}\p{N}])/giu;

/**
 * A title as a page shows it: no promoter's framing, no phone number, no marks that only shout. The words are never changed. Empty when
 * the title was nothing but a phone number; sync holds a listing whose title says nothing.
 */
export function cleanTitle(title: string): string {
  let cleaned = title.replace(PHONE_IN_TITLE, " ");
  if (cleaned !== title) {
    // What led to the number or stood around it says nothing without it: "Jam (<number>)", "Jam, <number>!!!", "<number>: Jam".
    cleaned = cleaned
      .replace(/[([][\s/,&|\u2013\u2014-]*[)\]]/g, " ")
      .replace(/\s+(?=[)\]])/g, "")
      .replace(/^[\s,:;/|&\u2013\u2014-]+/, "")
      .replace(/[\s,:;/|&\u2013\u2014-]+([!?.]*)\s*$/, "$1");
  }
  cleaned = cleaned.replace(/[\u200b\u2060\ufeff]/g, "");
  for (const pattern of NOISE_PATTERNS) cleaned = cleaned.replace(pattern, " ");
  cleaned = cleaned.trim().replace(/\s+/g, " ");
  const tidy = cleaned
    .replace(/^(?:([#!*~_=@|])\1+|[#|](?=\s))\s*/, "")
    .replace(/([!?])\1+$/, "$1")
    // One letter and a hash is a name ("C#"), so its hash stays.
    .replace(/(?:(?<!\b\p{L})#+|([*~_=@,])\1+|\s[-|\u2013\u2014/&,\s]+|\|+)$/u, "")
    .trim();
  return tidy || cleaned;
}

/**
 * Titles that sell a service or a school's places. No event is behind one, so its listing is held. Each needs the words of an offer:
 * "training" or "college" alone is a workshop or a fest.
 */
const ADVERTISEMENTS: RegExp[] = [
  /^(join the )?(best|top)\b.*\b(online training|training institutes?|coaching cent(er|re)s?)\b/i,
  // The seller's words with it: a heritage group's "site visit to the tombs" is an outing.
  /\b(call|contact|whats ?app|message)\b.*\bfor a site visit\b/i,
  /\bsell your (old )?(car|bike|scrap)\b/i,
  /\bofficial presentation of\b.*\b(college|university)\b/i,
  // Not "Free Admission Open Mic Night" or "Admission Open to All".
  /(?<!\bfree )\badmissions? open\b(?! (mic|air|house|jam|to (all|every|the public))\b)/i,
  /\bentrance ?test\b/i,
  /\bscholarship test\b/i,
  /\bconsultant\b.*\bis available (in|at)\b/i,
  /\bstreaming (from |on )?[a-z]{3,9} \d{1,2} on\b/i,
  /^cctv( cameras?)?$/i,
  /\blet your home (shine|sparkle|glow)\b/i,
];

export function isAdvertisement(title: string): boolean {
  // As it came too: cleaning takes "call" away together with the number after it.
  const texts = [title, cleanTitle(title)].map((text) => text.normalize("NFKC"));
  return ADVERTISEMENTS.some((pattern) => texts.some((text) => pattern.test(text)));
}

/** Whether a start is exactly midnight in India, which is what a source prints when whoever posted it gave no time. */
export function isIstMidnight(startsAt: string): boolean {
  return startsAt.endsWith("T18:30:00.000Z");
}

/** Ticket links must be absolute web URLs, never executable or relative schemes. */
export function isSourceUrl(value: string): boolean {
  return /^https?:\/\//i.test(value) && URL.canParse(value);
}

/** Covers are hotlinked, so on top of isSourceUrl they must be https. */
export function httpsCover(value: unknown): string | null {
  const text = readString(value);
  return text && isSourceUrl(text) && /^https:/i.test(text) ? text : null;
}
