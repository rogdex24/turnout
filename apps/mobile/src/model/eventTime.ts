import { type TicketPrice, ticketPrices } from "@turnout/contract/price";

/** Show times as the server writes them: `starts_at_local` is Indian time with its offset, or a bare date. Shown as written, whatever the phone's zone. */
export interface LocalTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dateOnly: boolean;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const LOCAL = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;

export function parseLocal(value: string): LocalTime | null {
  const m = LOCAL.exec(value);
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dateOnly = m[4] === undefined;
  const [hour, minute] = dateOnly ? [0, 0] : [Number(m[4]), Number(m[5])];
  const real = new Date(Date.UTC(year, month - 1, day));
  const valid = real.getUTCMonth() === month - 1 && real.getUTCDate() === day && hour < 24 && minute < 60;
  return valid ? { year, month, day, hour, minute, dateOnly } : null;
}

/** Only the day is known. Midnight sharp is what a listing prints when it has no time, as in `gettingHome`. */
export function dayOnly(event: { is_all_day: boolean; starts_at_local: string }): boolean {
  const local = parseLocal(event.starts_at_local);
  return event.is_all_day || (local !== null && local.hour === 0 && local.minute === 0);
}

/**
 * Whether the event has begun at `now`: from `starts_at`, else `starts_at_local` (a bare date counts from midnight in India). A time
 * it cannot read is not started, so the page keeps Book and Save rather than hiding them by mistake.
 */
export function eventStarted(event: { starts_at: string | null; starts_at_local: string }, now: number): boolean {
  const local = event.starts_at_local;
  const start = Date.parse(event.starts_at ?? (/^\d{4}-\d{2}-\d{2}$/.test(local) ? `${local}T00:00:00+05:30` : local));
  return !Number.isNaN(start) && now >= start;
}

/** "Sat 7 Nov" */
export function formatEventDay(value: string): string {
  const t = parseLocal(value);
  if (!t) return value;
  const weekday = WEEKDAYS[new Date(Date.UTC(t.year, t.month - 1, t.day)).getUTCDay()];
  return `${weekday} ${t.day} ${MONTHS[t.month - 1]}`;
}

/** "Thu 14 to Sun 17 Jan", "Sat 31 Jul to Mon 2 Aug", or one day alone. `weekdays` false: "14 to 17 Jan". */
export function formatDayRange(first: string, last: string, weekdays = true): string {
  const [from = "", to = ""] = [first, last].map((day) => formatEventDay(day).slice(weekdays ? 0 : 4));
  if (first === last) return to;
  return `${first.slice(0, 7) === last.slice(0, 7) ? from.slice(0, -4) : from} to ${to}`;
}

/** "7:00 PM", or null for a show that only has a date. */
export function formatEventTime(value: string): string | null {
  const t = parseLocal(value);
  if (!t || t.dateOnly) return null;
  const hour12 = t.hour % 12 === 0 ? 12 : t.hour % 12;
  return `${hour12}:${String(t.minute).padStart(2, "0")} ${t.hour < 12 ? "AM" : "PM"}`;
}

/** "Sat 7 Nov, 7:00 PM". Day and time are joined with a comma, never a middle dot. */
export function formatEventWhen(value: string): string {
  const time = formatEventTime(value);
  return time ? `${formatEventDay(value)}, ${time}` : formatEventDay(value);
}

/** "Sat 7:00 PM" for a card under a day label, or "Sat 7 Nov" for a show that only has a date. Falls back to the text as written. */
export function formatEventShort(value: string): string {
  const t = parseLocal(value);
  if (!t) return value;
  const time = formatEventTime(value);
  if (!time) return formatEventDay(value);
  return `${WEEKDAYS[new Date(Date.UTC(t.year, t.month - 1, t.day)).getUTCDay()]} ${time}`;
}

export interface PriceFields {
  is_free: boolean;
  price_min: number | null;
  price_max: number | null;
  currency: string;
  tickets?: readonly TicketPrice[] | undefined;
}

/** Indian digit grouping: 1,25,000. */
export function groupIndian(n: number): string {
  const digits = String(Math.round(n));
  if (digits.length <= 3) return digits;
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${head},${digits.slice(-3)}`;
}

/** "Free", "₹499", "₹499 to ₹1,499", or null when the source gave no price. */
export function formatPrice(p: PriceFields): string | null {
  if (p.is_free) return "Free";
  const low = p.price_min ?? p.price_max;
  if (low === null) return null;
  const high = p.price_max ?? low;
  return low === high ? money(low, p.currency) : `${money(low, p.currency)} to ${money(high, p.currency)}`;
}

const money = (n: number, currency: string) => (currency === "INR" ? `₹${groupIndian(n)}` : `${currency} ${groupIndian(n)}`);

/** What a ticket costs, as its row says it. */
export const ticketAmount = (price: number, currency: string): string => (price === 0 ? "Free" : money(price, currency));

export interface PriceHeadline {
  amount: string;
  /** "From" goes before the amount. */
  isRange: boolean;
  /** `amount` is words, because no amount holds for everyone or nothing is left. */
  words?: true;
}

/** The price as a card shows it: the lowest price for one person and whether the show has a range, or words. Null with no price. */
export function priceFrom(p: PriceFields): PriceHeadline | null {
  const prices = ticketPrices(p.tickets);
  if (prices?.words) return { amount: prices.words, isRange: false, words: true };
  if (p.is_free) return { amount: "Free", isRange: false };
  if (prices && prices.forOne !== null) return { amount: money(prices.forOne, p.currency), isRange: prices.kind === "range" };
  const low = p.price_min ?? p.price_max;
  if (low === null) return null;
  const high = p.price_max ?? low;
  const amount = formatPrice({ ...p, price_min: low, price_max: low });
  return amount === null ? null : { amount, isRange: high !== low };
}
