/**
 * Reads the facts of an event out of a host's post: plain rules over the caption, no model and no I/O. What it finds is a suggestion
 * that a person checks before anything is published, so it prefers a missing fact to a wrong one: a day in doubt gives no start, and a
 * fact with no words behind it is null. Why not a date library: docs/technical/decisions.md, 2026-12-29.
 */
import { AREAS, areaLabel, inferArea } from "../catalog/area.js";
import { addDaysToDate, DAY_MS, istCalendarDate, istLocalToIso } from "../utils/time.js";

/** The exact words of the caption that a fact came from: `caption.substr(at, words.length) === words`. */
export interface Words {
  at: number;
  words: string;
}

export interface CaptionDate {
  /** The India day, YYYY-MM-DD. */
  day: string;
  /** ISO instant. Null when no time was found or the day is in doubt; the warnings say which. */
  startsAt: string | null;
  endsAt: string | null;
  timeFound: boolean;
  from: Words[];
}

export interface CaptionFacts {
  title: (Words & { value: string }) | null;
  dates: CaptionDate[];
  venue: (Words & { value: string }) | null;
  /** The rest of the line that names the place: a street, an area. */
  address: (Words & { value: string }) | null;
  /** Rupees for one person. 0 only when the caption says entry is free. */
  price: (Words & { value: number }) | null;
  link: (Words & { value: string }) | null;
  warnings: string[];
  /** Its words speak of a change, a cancelled date or an evening that has been. */
  calledOff: boolean;
  /**
   * It names a day that the rules could not settle, so a post with no day to come may still announce one. `until` is the last day it can
   * mean, or null when the words do not say.
   */
  doubt: { until: string | null } | null;
}

/** One rule for the admin and the reader of Instagram. A day with no start is over once the day is. */
export const isOver = ({ day, startsAt }: Pick<CaptionDate, "day" | "startsAt">, now: Date): boolean =>
  startsAt === null ? day < istCalendarDate(now) : startsAt <= now.toISOString();

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?![a-z])\\.?";
const WEEKDAY = "(?:sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?)";
/** A day number, and not the hour of "5 PM", "5:30" or "4 to 6 PM". */
const NUMBER = "\\d{1,2}(?:st|nd|rd|th)?(?![\\w:]|\\.\\d|\\s*(?:am|pm|a\\.m|p\\.m|noon)\\b)";
const DAY = `${NUMBER}(?<=[a-z]|\\d(?!\\s*(?:-|–|—|to)\\s*\\d{1,2}(?:[:.]\\d\\d)?\\s*(?:am|pm)\\b))`;
const MORE_DAYS = `(?:\\s*(?:-|–|—|to|&|and|,|/)\\s*${DAY})*`;
const YEAR = "(?:[\\s,]*(20\\d\\d|'\\d\\d)(?!\\d))?";
const DATE = new RegExp(
  `\\b(${DAY}${MORE_DAYS})(?:\\s+of)?[\\s,-]*(${MONTH})${YEAR}|\\b(${MONTH})[\\s,-]*(${NUMBER}${MORE_DAYS})${YEAR}|\\b(\\d{1,2})[/.-](\\d{1,2})[/.-](20\\d\\d|\\d\\d)\\b`,
  "gi",
);
const RANGE_WORD = /^\s*(?:-|–|—|to|till|until)\s*$/i;

const CLOCK = "(\\d{1,2})(?:[:.](\\d\\d))?\\s*(am|pm|a\\.m\\.?|p\\.m\\.?|noon)?(?![\\w:])";
const TIME = new RegExp(`(?<![\\d:.₹])${CLOCK}(?:\\s*(?:-|–|—|to|till|until)\\s*${CLOCK})?`, "gi");
/** A time after one of these is an end, or not the start of the event. */
const NOT_A_START =
  /(?:\bto|till|until|upto|up to|by|before|after|ends?|closes?|check-?\s?(?:in|out)|doors?(?: open)?|gates?(?: open)?|entry|reporting(?: time)?)(?: at| from| time)?[\s:–—-]*$|\b(?:bookings?|tickets?|(?:pre-?\s?)?sales?|registrations?)\b[^|,.!]*$/i;
/** "6 PM doors open", "6 PM entry". Not "6 PM, entry free". */
const DOORS_AFTER = /^\s*[(–—-]?\s*(?:doors?|gates?|entry(?!\s*(?:fees?|free|is|:|₹|rs))|check-?\s?in|reporting|pick-?\s?up)\b/i;

const DATE_MARK = /^[^\p{L}\p{N}]*(?:📅|🗓|📆)|^[^\p{L}\p{N}]*(?:[a-z]+\s)?(?:dates?|when|date (?:&|and) time)\s*[:–—-]/iu;
const TIME_MARK = /^[^\p{L}\p{N}]*(?:[🕐-🕧]|⏰|🕰|⏱)|^[^\p{L}\p{N}]*(?:time|timings?)\s*[:–—-]/iu;
const PLACE_MARK = /^[^\p{L}\p{N}]*📍|^[^\p{L}\p{N}]*(?:venue|location|where|place|address)\s*[:–—-]/iu;
const PLACE_LABEL = /^[^\p{L}\p{N}@]*(?:(?:venue|location|where|place|address)\s*[:–—-]+)?\s*/iu;
/** A new fact often starts with its emoji in the middle of a line. */
const SEGMENT = /\n|(?=📅|🗓|📆|📍|⏰|🕰|⏱|[🕐-🕧])/u;

/** The date is about something else: a deadline, an offer, or what has been. */
const DEADLINE =
  /\b(?:last (?:date|day)|deadline|early bird|offer|clos(?:es?|ing)|registrations?|register|ends?|valid|refunds?|book (?:by|before))\b/i;
/** What stands before a date that is not the day of the event. */
const NOT_THE_DAY =
  /\b(?:(?:till|until|upto|up to|before|by|ends?|closes?)[\s:–—-]*|(?:last (?:date|day)|deadline|registrations?|bookings?|tickets?|sales?|early bird)\b[^|,.!]*)$|(?:₹|\brs\.?|\binr)\s*[\d,]+(?:\/-)?\s+from\s+$/i;
/** A day or an hour that belongs to the sale and not to the evening: "Bookings open tomorrow", "Tickets drop at 10 AM". */
const SALE_OPENS =
  /\b(?:bookings?|tickets?|passes|slots|(?:pre-?\s?)?sales?|registrations?)\b.*\b(?:opens?|opening|drops?|dropping|live|starts?|begins?|out)\b|\b(?:opens?|opening|releas\w+|dropping)\s+(?:\w+\s+)?(?:bookings?|tickets?|passes|slots|registrations?)\b/i;
const PAST =
  /\b(?:throwback|flashback|look(?:ing)? back|was|were|had|captured|recorded|happened|took place|celebrated|last (?:week|month|year|night|sunday|saturday))\b/i;
/** A changed date, or a post about an evening that has been. "90s Throwback Night" is neither. */
const CALLED_OFF = new RegExp(
  "\\b(?:postponed|preponed|cancelled|canceled|rescheduled|shifted|called off|new date|instead of|moved (?:to|from)|flashback" +
    "|throwback(?!\\s+(?:night|evening|party|edition|music|hits|songs|tunes))" +
    `|(?:earlier|not on|now on)[\\s:]+(?:the\\s+)?(?:\\d+|${MONTH}|${WEEKDAY}\\b))\\b`,
  "i",
);
/** Only this stands between the dates of one list, so they share the time that follows. */
const LIST_JOIN = new RegExp(`\\b(?:${WEEKDAY}|and|dates?)\\b`, "gi");
const REPEATS = new RegExp(`\\b(?:every|each)\\s+(?:${WEEKDAY}|day|week|weekend|month|alternate|other|second|first|last)`, "i");
const SPOKEN = new RegExp(`\\b(today|tonight|tomorrow|this\\s+(${WEEKDAY}))\\b`, "gi");
/**
 * A day said so loosely that only a person can place it: "next Sunday", "this weekend", "New Year's Eve", "03/01". Not opening hours,
 * "Monday to Friday", which are blanked out first, and not "24/7" or "4/5 PM".
 */
const LOOSE = new RegExp(
  `(?<!\\b(?:last|past|every|each)\\s+)\\b(?:(next\\s+)?(?:weekend|(${WEEKDAY}))|(new year['’]?s eve|nye|31st\\s+(?:night|eve|party)))\\b` +
    "|(?<![\\d/.])(?!24/7)(\\d{1,2})/(\\d{1,2})(?![\\d/]|\\s*[ap]\\.?m)",
  "gi",
);
const WEEKDAY_RANGE = new RegExp(`\\b${WEEKDAY}\\s*(?:-|–|—|to)\\s*${WEEKDAY}\\b`, "gi");
/** A no-year date further off than this is one that has just passed, not one a host announces. */
const FAR_DAYS = 200;
const LONGEST_HOURS = 14;

/** Words of `AREA_ALIASES` that mean something else in an ad: a fixed deposit, or a part of many other cities. */
const NOT_AN_AREA = /\b(?:fd|old\s*city|red\s*hills)\b/gi;

/** Whether the words name the city or one of its areas. */
export const namesHyderabad = (text: string): boolean =>
  /hyderabad|\bhyd\b|హైదరాబాద్|हैदराबाद/i.test(text) || inferArea(text.replace(NOT_AN_AREA, " "), null) !== "other";

/** Cities a tour also plays. Not Goa or another place that a trip from here goes to. */
const OTHER_CITY =
  /\b(?:mumbai|bombay|pune|(?:new )?delhi|gurgaon|gurugram|noida|bengaluru|bangalore|chennai|kolkata|ahmedabad|jaipur|lucknow|chandigarh|indore|kochi|vizag|visakhapatnam|vijayawada)\b/i;

/** The caption as the rules read it, and where each of its characters stands in the caption as pasted. */
function normalized(caption: string): { text: string; at: number[] } {
  let text = "";
  const at: number[] = [];
  let index = 0;
  for (const char of caption) {
    // Instagram captions use styled Unicode letters and digits. Joiners and emoji selectors would split a word from its mark.
    const plain = /^(?:\p{Default_Ignorable_Code_Point}|\u20e3)$/u.test(char) ? "" : char === "\r" ? "\n" : char.normalize("NFKC");
    text += plain;
    for (let i = 0; i < plain.length; i += 1) at.push(index);
    index += char.length;
  }
  at.push(index);
  return { text, at };
}

interface Segment {
  text: string;
  start: number;
}

interface Found {
  day: string;
  /** False when the words leave the day or the time in doubt. */
  sure: boolean;
  from: number;
  to: number;
  segment: number;
}

/** What the reading of the days leaves behind, besides the days. */
interface Notes {
  warnings: Set<string>;
  /** Lines with a date that was left out, whose time may belong to it. */
  unread: Set<number>;
  /** Days that may be the event's, each with its line. `until` as in `CaptionFacts.doubt`. */
  doubts: { segment: number; until: string | null }[];
}

interface Clock {
  start: string;
  end: string | null;
  /** The event ends the day after it starts. */
  nextDay: boolean;
  from: number;
  to: number;
}

const blank = (text: string, pattern: RegExp) => text.replace(pattern, (match) => " ".repeat(match.length));
const pad = (n: number) => String(n).padStart(2, "0");

function realDay(year: number, month: number, day: number): string | null {
  const date = `${year}-${pad(month)}-${pad(day)}`;
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 && addDaysToDate(date, 0) === date ? date : null;
}

const weekdayOf = (day: string) => WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
const monthNumber = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

/** Minutes after midnight. `half` is the am or pm the other end of a range lends. */
function minutes(hour: string, minute: string | undefined, half: string | undefined): number | null {
  const h = Number(hour);
  const m = Number(minute ?? 0);
  if (m > 59) return null;
  const p = half?.toLowerCase();
  if (p === undefined) return h >= 13 && h <= 23 && minute !== undefined ? h * 60 + m : null;
  if (h < 1 || h > 12) return null;
  return ((h % 12) + (p.startsWith("p") || p === "noon" ? 12 : 0)) * 60 + m;
}

const clockText = (total: number) => `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;

/** The times that can be a start in a stretch of text whose dates are blanked out. Null when one is there and cannot be told. */
function readClocks(text: string, offset: number): Clock[] | null {
  const clocks: Clock[] = [];
  for (const match of text.matchAll(TIME)) {
    const [whole, h1, m1, p1, h2, m2, p2] = match;
    if (h1 === undefined || (!p1 && !p2 && !(m1 !== undefined && Number(h1) >= 13))) continue;
    const before = text.slice(0, match.index);
    if (NOT_A_START.test(before) || DOORS_AFTER.test(text.slice(match.index + whole.length))) continue;
    // "6 & 8 PM" is two times, and only the second can be read.
    if (/\d\s*(?:&|and|,|\/|or)\s*$/i.test(before)) return null;
    let start = minutes(h1, m1, p1 ?? undefined);
    let end = h2 === undefined ? null : minutes(h2, m2, p2 ?? undefined);
    if (start === null && end !== null && p2) {
      // "7-9 PM" lends its PM, and "11-2 PM" cannot: 11 PM is after 2 PM.
      start = minutes(h1, m1, p2);
      if (start !== null && start >= end) start = (start + 720) % 1440;
      // "8-12 PM" may be a morning or an evening that ends at midnight.
      if (end === 720 || end === 0) return null;
    }
    // "12 AM" on a Sunday is the night before to some and the night after to others.
    if (start === null || start === 0) return null;
    // "11 PM - 3 PM" is a slip, and either end can be the wrong one.
    if (end !== null && end <= start && p1?.[0]?.toLowerCase() === p2?.[0]?.toLowerCase()) return null;
    // "11 AM - 12 AM" is most likely noon, and an end most of a day later is a slip.
    if (end !== null && ((end === 0 && start < 720) || (end - start + 1440) % 1440 > LONGEST_HOURS * 60)) end = null;
    clocks.push({
      start: clockText(start),
      end: end === null ? null : clockText(end),
      nextDay: end !== null && end <= start,
      from: offset + match.index,
      to: offset + match.index + whole.trimEnd().length,
    });
  }
  const starts = new Set(clocks.map((clock) => clock.start));
  return starts.size > 1 ? null : clocks;
}

/**
 * `isAd` says that the day of posting can be off by one and that people still read it days later, so "today" and "tomorrow" stay in doubt.
 */
export function readCaption(caption: string, postedAt: string, isAd = false): CaptionFacts {
  const { text, at } = normalized(caption);
  const words = (from: number, to: number): Words => ({ at: at[from] ?? 0, words: caption.slice(at[from], at[to]) });
  const posted = istCalendarDate(new Date(postedAt));
  const warnings = new Set<string>();

  const segments: Segment[] = [];
  let start = 0;
  for (const part of text.split(SEGMENT)) {
    segments.push({ text: part, start });
    start += part.length;
    if (text[start] === "\n") start += 1;
  }
  // A tag, a name and an address on the web hold no facts, and "#2027" or "@club5pm" would read like one.
  const plain = segments.map((segment) => blank(blank(segment.text, /https?:\/\/\S+/gi), /[#@][\p{L}\p{N}_.]+/gu));

  const { dates, unread, doubt } = readDates(plain, segments, posted, isAd, warnings);
  const calledOff = CALLED_OFF.test(text);
  if (calledOff) warnings.add("It speaks of a change, a cancelled date or an evening that has been. Read it before adding.");

  const plainText = plain.reduce((line, part, index) => line.padEnd(segments[index]?.start ?? 0) + part, "");
  const isDate = new Set(dates.map((date) => date.segment));
  const undated = plain.map((line, index) => {
    let rest = line;
    for (const date of dates)
      if (date.segment === index) {
        const [from, to] = [date.from - (segments[index]?.start ?? 0), date.to - (segments[index]?.start ?? 0)];
        rest = rest.slice(0, from) + " ".repeat(to - from) + rest.slice(to);
      }
    return rest;
  });
  const clocksOf = (index: number) => readClocks(undated[index] ?? "", segments[index]?.start ?? 0);
  /** A line that is a time and nothing else, or that is marked as one. */
  const isClock = (index: number) =>
    !isDate.has(index) && (TIME_MARK.test(plain[index] ?? "") || /^[^\p{L}\p{N}]*$/u.test((plain[index] ?? "").replace(TIME, "")));

  /** Dates share a time only as one list, "9th & 16th January". In "Closed on 1 January, see you on 2 January" the time is not for both. */
  const isList = (some: Found[]) =>
    some.every((date, index) => {
      const last = some[index - 1];
      return last === undefined || !/[\p{L}\p{N}]/u.test(plainText.slice(last.to, date.from).replace(LIST_JOIN, ""));
    });

  /** The time of the date in this segment: on its own line, else on the clock lines that follow it. */
  const timeOf = (segment: number): Clock | null | "unclear" => {
    const own = clocksOf(segment);
    let next = segment + 1;
    if (own === null || own.length > 0) {
      // The time beside a date we did not take, such as the day the sale opens, may be that one's.
      const shared = unread.has(segment) || !isList(dates.filter((date) => date.segment === segment));
      return own === null || shared ? "unclear" : longest(own);
    }
    while (isDate.has(next)) next += 1;
    const sharing = dates.filter((date) => date.segment >= segment && date.segment < next);
    const found: Clock[] = [];
    for (; next < segments.length && !isDate.has(next); next += 1) {
      if (!isClock(next)) continue;
      const clocks = clocksOf(next);
      if (clocks === null) return "unclear";
      found.push(...clocks);
    }
    if (new Set(found.map((clock) => clock.start)).size > 1) return "unclear";
    if (found.length === 0) return null;
    return isList(sharing) ? longest(found) : "unclear";
  };
  const longest = (clocks: Clock[]): Clock => clocks.find((clock) => clock.end !== null) ?? clocks[0]!; // every caller passes one or more

  const byDay = new Map<string, { sure: boolean; from: Words[]; clocks: Clock[]; unclear: boolean }>();
  for (const date of dates) {
    const held = byDay.get(date.day) ?? { sure: true, from: [], clocks: [], unclear: false };
    held.sure &&= date.sure;
    held.from.push(words(date.from, date.to));
    const time = timeOf(date.segment);
    if (time === "unclear") held.unclear = true;
    else if (time !== null) held.clocks.push(time);
    byDay.set(date.day, held);
  }
  // "Time: 5 PM" above the date, once in the whole caption.
  if (dates.length > 0 && [...byDay.values()].every((date) => date.clocks.length === 0 && !date.unclear)) {
    const lines = segments.flatMap((_, index) => (isClock(index) && TIME_MARK.test(plain[index] ?? "") ? [clocksOf(index)] : []));
    const all = lines.flatMap((line) => line ?? []);
    const unclear = lines.includes(null) || (all.length > 0 && !isList(dates)) || new Set(all.map((clock) => clock.start)).size > 1;
    for (const date of byDay.values()) {
      if (unclear) date.unclear = true;
      else if (all.length > 0) date.clocks.push(longest(all));
    }
  }

  const read: CaptionDate[] = [...byDay].map(([day, { sure, from, clocks, unclear }]) => {
    const several = unclear || new Set(clocks.map((clock) => clock.start)).size > 1;
    if (several) warnings.add("It gives several times, or one that can be read two ways. Fill the start yourself.");
    else if (clocks.length === 0 && sure) warnings.add("No start time found.");
    const clock = several || clocks.length === 0 ? null : longest(clocks);
    const startsAt = clock !== null && sure && !calledOff ? istLocalToIso(`${day}T${clock.start}`) : null;
    if (startsAt !== null && startsAt <= postedAt) {
      warnings.add("The time had passed when this was posted.");
      return { day, startsAt: null, endsAt: null, timeFound: true, from };
    }
    return {
      day,
      startsAt,
      endsAt: startsAt !== null && clock?.end ? istLocalToIso(`${clock.nextDay ? addDaysToDate(day, 1) : day}T${clock.end}`) : null,
      timeFound: clock !== null,
      from: clock === null ? from : [...from, words(clock.from, clock.to)],
    };
  });
  read.sort((a, b) => a.day.localeCompare(b.day));
  if (REPEATS.test(text)) warnings.add("It says it repeats. Add each date on its own.");

  return {
    title: readTitle(segments, plain, words),
    dates: read,
    ...readPlace(segments, plain, words, warnings),
    price: readPrice(segments, words, warnings),
    link: readLink(text, words),
    calledOff,
    warnings: [...warnings],
    doubt,
  };
}

/** Every day the caption announces, from the lines marked as dates when there are any. */
function readDates(
  plain: string[],
  segments: Segment[],
  posted: string,
  isAd: boolean,
  warnings: Set<string>,
): { dates: Found[]; unread: Set<number>; doubt: CaptionFacts["doubt"] } {
  const notes: Notes = { warnings, unread: new Set(), doubts: [] };
  const { unread, doubts } = notes;
  const marked = plain.map((line) => DATE_MARK.test(line));
  const all = plain.map((line, index) => {
    const offset = segments[index]?.start ?? 0;
    if (marked[index] || !(DEADLINE.test(line) || PAST.test(line)))
      return datesIn(line, index, offset, marked[index] === true, posted, notes);
    // "Register now for 3 January" may name the event's day or the day the offer ends. A person can tell.
    const found = datesIn(line, index, offset, false, posted, { ...notes, warnings: new Set() });
    doubts.push(...found.map(({ day }) => ({ segment: index, until: day })));
    return [];
  });
  // The last day an ad can have started on, in India.
  const latest = isAd ? addDaysToDate(posted, 1) : posted;
  const inMarked = all.flatMap((found, index) => (marked[index] ? found : []));
  const printed = inMarked.length > 0 ? inMarked : all.flat();
  const read =
    printed.length > 0
      ? printed
      : plain.flatMap((line, index) => spokenIn(line, index, segments[index]?.start ?? 0, marked[index] === true, posted, latest, notes));
  if (read.length === 0)
    plain.forEach((line, segment) => {
      const until = looseIn(line, marked[segment] === true, posted, latest);
      if (until !== null) doubts.push({ segment, until });
    });
  const isRead = new Set([...all.flat(), ...read].map((date) => date.segment));
  for (const [index, line] of plain.entries()) {
    if (!marked[index] || isRead.has(index) || !/\p{L}/u.test(line.replace(DATE_MARK, ""))) continue;
    warnings.add("The line for the date has no day we can read.");
    // A day that had passed is settled, and one in doubt is noted already.
    if (!unread.has(index) && !doubts.some((doubt) => doubt.segment === index)) doubts.push({ segment: index, until: null });
  }
  const dates = isAd ? inHyderabad(read, plain, notes) : read;
  if (dates.length === 0 && doubts.length > 0 && warnings.size === 0) warnings.add("It gives a day we are not sure of. Fill it yourself.");
  // Beside a day that was read, words that give none, such as the last day to book, are not about another evening.
  const open = doubts.flatMap(({ until }) => (until === null && dates.length > 0 ? [] : [until]));
  const last = open.includes(null) ? null : (open.sort().at(-1) ?? null);
  return { dates, unread, doubt: open.length === 0 ? null : { until: last } };
}

/**
 * An ad of a tour gives each city's day, and we want ours. When it names another city, a day counts only by the words on its own line: of
 * several days one with Hyderabad and no other city, and a single day unless its line is about the other city. The rest are in doubt.
 */
function inHyderabad(dates: Found[], plain: string[], { warnings, doubts }: Notes): Found[] {
  if (dates.length === 0 || !plain.some((line) => OTHER_CITY.test(line))) return dates;
  warnings.add("It names another city too. Check which day is Hyderabad's.");
  const isTour = new Set(dates.map(({ day }) => day)).size > 1;
  const ours = dates.filter(({ segment }) => {
    const line = plain[segment] ?? "";
    return isTour ? namesHyderabad(line) && !OTHER_CITY.test(line) : namesHyderabad(line) || !OTHER_CITY.test(line);
  });
  if (ours.length === 0) doubts.push(...dates.map(({ segment, day }) => ({ segment, until: day })));
  // The hour below a list of cities can be another city's.
  return isTour ? ours.map((date) => ({ ...date, sure: false })) : ours;
}

/** The part of a line around a place in it, up to the full stop or bar on each side. The dot of "10.30" ends nothing. */
function sentenceAt(line: string, from: number, to: number): string {
  const end = /[.!?|](?!\d)/;
  return (line.slice(0, from).split(new RegExp(end, "g")).at(-1) ?? "") + line.slice(from, to) + (line.slice(to).split(end)[0] ?? "");
}

function datesIn(
  line: string,
  segment: number,
  offset: number,
  marked: boolean,
  posted: string,
  { warnings, unread, doubts }: Notes,
): Found[] {
  const found: Found[] = [];
  const doubt = (message: string, until: string | null) => {
    warnings.add(message);
    doubts.push({ segment, until });
    return false;
  };
  const weekdays = new Set([...line.matchAll(new RegExp(`\\b${WEEKDAY}s?\\b`, "gi"))].map((match) => match[0].slice(0, 3).toLowerCase()));
  let last: { end: number } | null = null;
  for (const match of line.matchAll(DATE)) {
    const [whole, days1, month1, year1, month2, days2, year2, d, m, y] = match;
    const before = line.slice(0, match.index);
    // "3 January to 5 January" and "3 January, 3 PM till 5 January" are one range.
    const between =
      last === null ? null : blank(line.slice(last.end, match.index), new RegExp(`${TIME.source}|[,|]|\\b${WEEKDAY}\\b`, "gi"));
    const endsRange = between !== null && RANGE_WORD.test(between);
    const month = monthNumber(month1 ?? month2 ?? "") || Number(m);
    const typed = year1 ?? year2 ?? y;
    const list = days1 ?? days2 ?? d ?? "";
    const numbers = [...list.matchAll(/\d+/g)].map((number) => Number(number[0]));
    const dayOf = (number: number) =>
      typed === undefined ? nextDay(month, number, posted) : realDay(Number(typed.replace("'", "").padStart(4, "20")), month, number);
    const hadPassed = (day: string) => day < posted || (typed === undefined && isFar(day, posted));
    const end = dayOf(numbers.at(-1) ?? 0);
    const isOpen = end === null || !hadPassed(end);
    if (!endsRange && NOT_THE_DAY.test(before)) {
      warnings.add("It gives a last day or a day for booking.");
      if (isOpen) doubts.push({ segment, until: null });
      unread.add(segment);
      continue;
    }
    if (SALE_OPENS.test(sentenceAt(line, match.index, match.index + whole.length))) unread.add(segment);
    // "You may 5 times" is not a day in May.
    if (!marked && /^may$/i.test(month2 ?? "") && weekdays.size === 0 && year2 === undefined && /^\d+$/.test(days2 ?? "")) continue;
    // "3 to 5 January" and "3 January to 5 January" are one trip or one fair, and only the host knows when each day starts.
    const isRange = /(?:-|–|—|\bto\b)/i.test(list) || endsRange;
    for (const number of endsRange ? [] : isRange ? numbers.slice(0, 1) : numbers) {
      const day = dayOf(number);
      if (day === null) {
        doubt(`"${whole.trim()}" is not a day we can read.`, null);
        unread.add(segment);
        continue;
      }
      if (hadPassed(day)) {
        warnings.add(`"${whole.trim()}" had passed when this was posted.`);
        unread.add(segment);
        continue;
      }
      // The day that was meant can be the next such weekday.
      const sure =
        weekdays.size === 0 ||
        weekdays.has(weekdayOf(day) ?? "") ||
        doubt(`"${whole.trim()}" is not the weekday it says.`, addDaysToDate(day, 6));
      found.push({ day, sure, from: offset + match.index, to: offset + match.index + whole.trimEnd().length, segment });
    }
    if (isRange) {
      warnings.add("It runs over several days. Fill the start yourself.");
      if (isOpen) doubts.push({ segment, until: end });
      const first = found.at(-1);
      if (first) first.sure = false;
      if (first) first.to = offset + match.index + whole.trimEnd().length;
    }
    last = { end: match.index + whole.length };
  }
  return found;
}

const isFar = (day: string, posted: string) => (Date.parse(day) - Date.parse(posted)) / DAY_MS > FAR_DAYS;

/** The next such date on or after the day of posting. */
function nextDay(month: number, day: number, posted: string): string | null {
  const year = Number(posted.slice(0, 4));
  // A 29 February can be up to eight years off, and then the caption is not about it.
  const here = realDay(year, month, day);
  return here !== null && here >= posted ? here : realDay(year + 1, month, day);
}

/** The first such weekday after the day of posting. */
function comingDay(wanted: string, posted: string): string {
  let day = addDaysToDate(posted, 1);
  while (weekdayOf(day) !== wanted) day = addDaysToDate(day, 1);
  return day;
}

/** "This Saturday", "tomorrow" and "today", counted from the day of posting. Read only when the caption prints no date. */
function spokenIn(
  line: string,
  segment: number,
  offset: number,
  marked: boolean,
  posted: string,
  latest: string,
  { warnings, doubts }: Notes,
): Found[] {
  // As with a printed date, words about booking or about what has been leave the day to a person.
  const inDoubt = DEADLINE.test(line) || PAST.test(line) || /\b(?:book|reserve|sign up|grab|buy)\b/i.test(line);
  const inviting = marked || /\b(?:happening|see you|join us)\b/i.test(line) || (readClocks(line, 0)?.length ?? 0) > 0;
  return [...line.matchAll(SPOKEN)].flatMap((match): Found[] => {
    const [whole, , weekday] = match;
    const wanted = weekday?.slice(0, 3).toLowerCase();
    if (!inviting) return [];
    if (NOT_THE_DAY.test(line.slice(0, match.index)) || SALE_OPENS.test(sentenceAt(line, match.index, match.index + whole.length)))
      return [];
    let day = whole.toLowerCase() === "tomorrow" ? addDaysToDate(posted, 1) : posted;
    if (wanted === undefined && latest !== posted) {
      warnings.add(`"${whole}" is in an ad, which runs for days. Fill the day yourself.`);
      doubts.push({ segment, until: addDaysToDate(day, 1) });
      return [];
    }
    if (wanted !== undefined) {
      if (weekdayOf(posted) === wanted || weekdayOf(latest) === wanted) {
        warnings.add(`"${whole}" was posted on that weekday, so it can be either week.`);
        doubts.push({ segment, until: comingDay(wanted, latest) });
        return [];
      }
      day = comingDay(wanted, posted);
    }
    if (inDoubt) {
      doubts.push({ segment, until: day });
      return [];
    }
    return [{ day, sure: true, from: offset + match.index, to: offset + match.index + whole.length, segment }];
  });
}

/** The last day that a loose day on this line can mean, read only when the caption gives no day and the line is a date's or has a time. */
function looseIn(line: string, marked: boolean, posted: string, latest: string): string | null {
  if (REPEATS.test(line) || (!marked && readClocks(line, 0)?.length === 0)) return null;
  const text = blank(line, WEEKDAY_RANGE);
  const days = [...text.matchAll(LOOSE)].flatMap((match): string[] => {
    const [whole, next, weekday, newYear, day, month] = match;
    const sentence = sentenceAt(text, match.index, match.index + whole.length);
    // The weekday of a printed date, a day off, a sale, and what has been.
    if (sentence.search(DATE) >= 0 || /\b(?:except|closed)\b/i.test(sentence) || PAST.test(sentence) || SALE_OPENS.test(sentence))
      return [];
    if (NOT_THE_DAY.test(text.slice(0, match.index))) return [];
    if (newYear !== undefined || day !== undefined) {
      const named = nextDay(Number(month ?? 12), Number(day ?? 31), posted);
      return named === null || isFar(named, posted) ? [] : [named];
    }
    // "Next Sunday" is the coming one to some and the one after it to others.
    return [addDaysToDate(comingDay(weekday?.slice(0, 3).toLowerCase() ?? "sun", latest), next === undefined ? 0 : 7)];
  });
  return days.sort().at(-1) ?? null;
}

const PLACE_WORD =
  /\b(?:stadium|caf[eé]|hall|club|studio|theatre|auditorium|centre|center|hub|grounds?|gardens?|park|bar|brewery|hotel|mall|lounge|library|gallery|arena|space|school|college)\b/iu;
const tidy = (value: string) =>
  value
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,|:–—-]+|[\s,|:.!–—-]+$/g, "")
    .trim();
const AREA_NAMES = new Set(["hyderabad", "hitechcity", ...AREAS.map((area) => areaLabel(area).toLowerCase().replace(/\s/g, ""))]);

function readPlace(
  segments: Segment[],
  plain: string[],
  words: (from: number, to: number) => Words,
  warnings: Set<string>,
): Pick<CaptionFacts, "venue" | "address"> {
  const none = { venue: null, address: null };
  let lines = segments.flatMap((segment, index) => {
    if (!PLACE_MARK.test(segment.text)) return [];
    const label = PLACE_LABEL.exec(segment.text)?.[0].length ?? 0;
    const line = segment.text.slice(label).split(/https?:|#/)[0] ?? "";
    // "📍 Venue:" with the name on the next line.
    const under = segments[index + 1];
    if (!tidy(line) && under && !DATE_MARK.test(under.text) && !TIME_MARK.test(under.text))
      return [{ line: under.text, from: under.start }];
    return [{ line, from: segment.start + label }];
  });
  // "7th February | Some Stadium"
  if (lines.length === 0) {
    lines = segments.flatMap((segment, index) => {
      const bar = segment.text.lastIndexOf("|");
      const line = segment.text.slice(bar + 1);
      return bar >= 0 && DATE_MARK.test(plain[index] ?? "") && PLACE_WORD.test(line) && !/\d/.test(line)
        ? [{ line, from: segment.start + bar + 1 }]
        : [];
    });
  }
  // A pin is also used for a route, for a list of sights and for "limited seats!".
  lines = lines.filter(({ line }) => tidy(line).length > 1 && !/!\s*$|➝|→|^\s*(?:route|places|limited)\b/iu.test(line));
  const first = lines[0];
  if (first === undefined) return none;
  if (new Set(lines.map(({ line }) => tidy(line).toLowerCase())).size > 1) {
    warnings.add("It names several places.");
    return none;
  }
  const line = first.line.trimEnd();
  const comma = line.indexOf(",");
  const cut = comma === -1 ? line.length : comma;
  const name = tidy(line.slice(0, cut));
  const spot = (from: number, to: number) => {
    const value = tidy(line.slice(from, to));
    const lead = line.slice(from, to).length - line.slice(from, to).trimStart().length;
    return value ? { value, ...words(first.from + from + lead, first.from + to) } : null;
  };
  // An area, a street address or a way to find it is not the name of the place.
  const isArea = name.split(/&|\/|\band\b/i).every((part) => AREA_NAMES.has(part.toLowerCase().replace(/\s/g, "")));
  if (/^(?:opp|near|behind|beside|next to|from\s|(?:plot|flat|door|shop) no\b)/i.test(name) || isArea) {
    return { venue: null, address: spot(0, line.length) };
  }
  return { venue: spot(0, cut), address: spot(cut + 1, line.length) };
}

const RUPEES = /(?:₹|\brs\.?|\binr)\s*(\d[\d,]*)(\/-)?|(?<![\w.,])(\d[\d,]*)(?:\.00)?\s*(?:\/-|\/ -|inr\b|rupees\b)/gi;
/** Money that is not the price of coming. */
const NOT_A_PRICE =
  /\b(?:off|coupons?|vouchers?|discounts?|cash\s?back|prizes?|win|worth|deposit|refund(?:able|s)?|penalty|late fee|donat\w+|raised|redeem\w*|grabs|checkout|extra|add-?\s?ons?|optional|surcharge)\b/i;
/** Something sold beside the entry, named before its amount ("Parking ₹50") or after it ("₹300 for lunch"). Not "₹499 with lunch". */
const EXTRA = "(?:materials?|kits?|parking|lunch|dinner|breakfast|snacks?|drinks?|meals?|food|merch\\w*|rentals?|transport|pick-?\\s?up)";
const EXTRA_BEFORE = new RegExp(`\\b${EXTRA}\\b[^|,.!;)]*$`, "i");
const EXTRA_AFTER = new RegExp(`^\\s*(?:for|towards)\\s+(?:the\\s+|your\\s+)?${EXTRA}\\b`, "i");
const FREE =
  /(?<!\b(?:no|not)\s(?:an?\s)?)\b(?:free\s+(?:entry|entrance|admission|registration|event|to attend)|(?:entry|entrance|admission)\s*(?:is|:|-|–)?\s*free)\b/i;
/** "Free entry on a cover charge", and not "free entry on Saturday". */
const FREE_ON = new RegExp(`^\\s*(?:on|upon|against)\\b(?!\\s+(?:\\d|${MONTH}|${WEEKDAY}\\b))`, "i");
const BUYING = /\b(?:buy|buying|purchase|order)\b/i;
/** A price for some people, for more than one, or that only starts there. */
const NOT_EVERYONE =
  /\b(?:couples?|for (?:two|three|four|\d+(?!\s*(?:hours?|hrs?|min)))|duo|pairs?|teams?|table|group|sessions|classes|course|(?:per|a) month|monthly|membership|season|kids?|child(?:ren)?|students?|members?|ladies|women|girls|onwards|starting|starts|from|upto)\b/i;

function readPrice(segments: Segment[], words: (from: number, to: number) => Words, warnings: Set<string>): CaptionFacts["price"] {
  const found: { value: number; from: number; to: number }[] = [];
  // An early price ends before the event does, and often stands on a line of its own.
  let doubt = segments.some(({ text }) => /\bearly[\s-]?bird/i.test(text));
  for (const { text, start } of segments) {
    const free = FREE.exec(text);
    if (free) {
      found.push({ value: 0, from: start + free.index, to: start + free.index + free[0].length });
      const after = text.slice(free.index + free[0].length);
      if (/\b(?:for|before|till|until|with|if)\b/i.test(after) || FREE_ON.test(after) || BUYING.test(text) || NOT_EVERYONE.test(text))
        doubt = true;
    }
    if (NOT_A_PRICE.test(text)) continue;
    for (const match of text.matchAll(RUPEES)) {
      const end = match.index + match[0].length;
      const value = Number((match[1] ?? match[3] ?? "").replace(/,/g, ""));
      const after = text.slice(end);
      if (EXTRA_BEFORE.test(text.slice(0, match.index)) || EXTRA_AFTER.test(after)) continue;
      if (/^\s*(?:lakhs?|crores?|cr\b)/i.test(after)) continue;
      // "₹499-999", "₹499/699", "₹1.5k": there is more to it than the number read.
      if (/^(?:\s*(?:-|–|—|\/|to|&|or)\s*(?:₹|rs\.?|inr)?\s*\d|\.\d|\s?k\b)/i.test(after) || NOT_EVERYONE.test(text)) doubt = true;
      found.push({ value, from: start + match.index, to: start + end });
    }
  }
  const first = found[0];
  if (first === undefined) return null;
  if (doubt || new Set(found.map(({ value }) => value)).size > 1 || !Number.isInteger(first.value)) {
    warnings.add("It gives several prices, or one that is not everyone's.");
    return null;
  }
  return { value: first.value, ...words(first.from, first.to) };
}

/** Pages that are not where one books: the host's own chat and profile, a map, a video. */
export const NOT_BOOKING =
  /^https:\/\/(?:[\w-]+\.)*(?:instagram\.com|ig\.me|wa\.me|wa\.link|whatsapp\.com|facebook\.com|fb\.com|fb\.me|play\.google\.com|apps\.apple\.com|youtube\.com|youtu\.be|spotify\.com|maps\.google\.com|goo\.gl|google\.com\/maps)(?:[/?]|$)/i;

/** Pages that sell or register, whatever the words beside them say. */
const BOOKING_SITE =
  /^https:\/\/(?:[\w-]+\.)*(?:lu\.ma|luma\.com|meetup\.com|meetu\.ps|forms\.gle|docs\.google\.com\/forms|district\.in|townscript\.com|eventbrite\.\w+|allevents\.in|bookmyshow\.com|razorpay\.com|rzp\.io)(?:[/?]|$)/i;
const BOOKING_WORD =
  /\b(?:book|bookings?|tickets?|pass(?:es)?|regist\w+|rsvp|sign[\s-]?up|forms?|enrol\w*|reserve|join|seats?|spots?|slots?)\b/i;
const OTHER_PAGE = /\b(?:menu|playlist|listen|watch|recordings?|photos|blog|article|maps?|directions?)\b/i;

/** The words that say what a link is for: those since the link before it on its line, else the line above. */
function wordsBefore(text: string, at: number): string {
  const lines = text
    .slice(0, at)
    .split("\n")
    .filter((line, index, all) => index === all.length - 1 || line.trim());
  const own =
    lines
      .at(-1)
      ?.split(/https?:\/\/\S+/i)
      .at(-1) ?? "";
  return /\p{L}/u.test(own) ? own : (lines.at(-2) ?? "");
}

function readLink(text: string, words: (from: number, to: number) => Words): CaptionFacts["link"] {
  const links = [...text.matchAll(/https:\/\/[^\s<>"'()[\]]+/gi)].flatMap((match) => {
    const value = match[0].replace(/[.,;:!?]+$/, "");
    const about = wordsBefore(text, match.index);
    const sells = !OTHER_PAGE.test(about) && (BOOKING_SITE.test(value) || BOOKING_WORD.test(about));
    return NOT_BOOKING.test(value) || !URL.canParse(value) || !sells ? [] : [{ value, from: match.index }];
  });
  const first = links[0];
  // Two pages: which one sells is for the person to say.
  if (first === undefined || new Set(links.map(({ value }) => value)).size > 1) return null;
  return { value: first.value, ...words(first.from, first.from + first.value.length) };
}

const EVENT_WORD =
  /\b(?:workshop|meet-?up|night|evening|trivia|quiz|open mic|jam|gig|concert|show|screening|class|session|walk|trek|ride|run|camp(?:ing)?|party|market|flea|fest(?:ival)?|exhibition|tournament|talk|experience|edition)\b/i;
/** "Join us for The Clay Evening, where ..." */
const INVITED =
  /(?:[Jj]oin us for|[Gg]et ready for|[Ss]ay hello to|[Ww]elcome to)\s+(?:our |an? )?(.{4,70}?)(?=\s*(?:[-–—.!,|:]|$)|\s+(?:(?:where|with|at|on)\b|and\s\p{Ll}))/gu;

const isName = (value: string): boolean => {
  const parts = value.split(/\s+/).filter((word) => /^\p{L}/u.test(word) && !/^(?:a|an|and|at|by|for|in|of|on|the|to|with)$/.test(word));
  return parts.length > 1 && parts.every((word) => /^\p{Lu}/u.test(word));
};

/** The first line or phrase that reads as the name of an event, else the first sentence. A person corrects it, so the rule stays short. */
function readTitle(segments: Segment[], plain: string[], words: (from: number, to: number) => Words): CaptionFacts["title"] {
  const lines = segments.flatMap((segment, index) => {
    const line = plain[index] ?? "";
    const value = tidy(line);
    const isFact =
      [DATE_MARK, TIME_MARK, PLACE_MARK].some((mark) => mark.test(line)) || /^\s*(?:[#[(•*✅❌-]|organi[sz]ed|hosted)/iu.test(segment.text);
    return isFact || !/\p{L}{3}/u.test(value) ? [] : [{ value, line, start: segment.start }];
  });
  const whole = ({ value, line, start }: (typeof lines)[number]) => ({
    value,
    ...words(start + line.length - line.trimStart().length, start + line.trimEnd().length),
  });
  const named = lines.find(({ value }) => value.length <= 80 && EVENT_WORD.test(value) && isName(value));
  if (named) return whole(named);
  for (const { line, start } of lines) {
    for (const match of line.matchAll(INVITED)) {
      const phrase = (match[1] ?? "").replace(/^(?:\p{Ll}[\p{L}-]*,?\s+)+/u, "").trim();
      const from = start + match.index + match[0].lastIndexOf(phrase);
      if ((phrase.match(/(?<!\p{L})\p{Lu}/gu)?.length ?? 0) > 1) return { value: tidy(phrase), ...words(from, from + phrase.length) };
    }
  }
  const first = lines.find(({ value }) => value.length <= 80 && EVENT_WORD.test(value) && !/\?$/.test(value)) ?? lines[0];
  if (first === undefined) return null;
  const sentence = first.value.length > 80 ? (/^.+?[.!?](?=\s)/.exec(first.value)?.[0] ?? first.value) : first.value;
  return { ...whole(first), value: tidy(sentence).slice(0, 120).trim() };
}
