/** The long holiday breaks: three or more days off in a row, the weekend counted. Zod-free. */

export interface HolidayBreak {
  slug: string;
  name: string;
  /** IST days, `YYYY-MM-DD`, both counted. */
  first_day: string;
  last_day: string;
}

/**
 * From the Telangana list for 2027, G.O.Rt.No.1743 of 28 November 2026, as printed at
 * https://telanganatoday.com/here-is-the-government-holiday-list-for-2027 and checked on 2026-12-28. That page prints some wrong
 * weekdays, so `test/holidays.test.ts` works these out from the dates alone.
 *
 * - Dasara counts 8 October (Maharnavami), which is only an optional holiday. Without it the break would be 9 and 10 October.
 * - Bakrid, 15 to 17 May, is left out. Its day hangs on the moon, which is seen about ten days before, after we would have begun to name
 *   the break. A day later or earlier there is no break at all. Add it once the day is announced.
 * - Eid ul Fitr is on 10 and 11 March, midweek. If the moon moves it a day later it runs into the weekend: add it then.
 *
 * A name is short, so that the card's title stays on two lines: 5 April is Babu Jagjivan Ram Jayanti in full.
 *
 * After the last one the app says nothing by itself, as the last train does when its time is old (`LAST_TRAIN` in metro.ts). The
 * list for the next year comes out around the end of November.
 */
export const HOLIDAY_BREAKS: readonly HolidayBreak[] = [
  { slug: "sankranti-2027", name: "Sankranti", first_day: "2027-01-14", last_day: "2027-01-17" },
  { slug: "good-friday-2027", name: "Good Friday", first_day: "2027-03-26", last_day: "2027-03-28" },
  { slug: "jagjivan-jayanti-2027", name: "Jagjivan Jayanti", first_day: "2027-04-03", last_day: "2027-04-05" },
  { slug: "bonalu-2027", name: "Bonalu", first_day: "2027-07-31", last_day: "2027-08-02" },
  { slug: "dasara-2027", name: "Dasara", first_day: "2027-10-07", last_day: "2027-10-10" },
  { slug: "deepavali-2027", name: "Deepavali", first_day: "2027-10-29", last_day: "2027-10-31" },
];

/** How many days before its first day a break is spoken of at all. */
export const BREAK_DAYS_AHEAD = 21;

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 3_600_000;

/** From `ahead` days before its first day until its last day ends in India. */
function isNear({ first_day, last_day }: HolidayBreak, now: number, ahead: number): boolean {
  const local = now + IST_OFFSET_MS;
  return local >= Date.parse(first_day) - ahead * DAY_MS && local < Date.parse(last_day) + DAY_MS;
}

export const findBreak = (slug: string): HolidayBreak | null => HOLIDAY_BREAKS.find((each) => each.slug === slug) ?? null;

/** The break that is on or comes next within `ahead` days, or null. */
export const comingBreak = (now: number, ahead = BREAK_DAYS_AHEAD): HolidayBreak | null =>
  HOLIDAY_BREAKS.find((each) => isNear(each, now, ahead)) ?? null;

/** The break an IST day falls in, once it is near enough to speak of. */
export const breakOn = (day: string, now: number): HolidayBreak | null =>
  HOLIDAY_BREAKS.find((each) => day >= each.first_day && day <= each.last_day && isNear(each, now, BREAK_DAYS_AHEAD)) ?? null;

/** What is left of a break. Once it has begun it starts today. */
export function breakDays({ first_day, last_day }: HolidayBreak, now: number): { from: string; to: string } {
  const today = new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
  return { from: today > first_day ? today : first_day, to: last_day };
}
