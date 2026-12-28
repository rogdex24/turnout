import { describe, expect, test } from "bun:test";
import { breakDays, breakOn, comingBreak, findBreak, HOLIDAY_BREAKS } from "@turnout/contract/holidays";

/** Telangana 2027: the general holidays, then the two optional ones that touch a run of days off. */
const GENERAL =
  "01-14 01-15 01-26 03-06 03-10 03-11 03-23 03-26 04-05 04-07 04-14 04-15 05-17 06-16 08-02 08-15 08-26 09-04 10-02 10-07 10-09 10-10 10-29 11-14 12-25 12-26";
const OPTIONAL = "01-16 10-08";
const DAY_MS = 86_400_000;

/** Every run of three or more days off in 2027, weekends counted, as "first last". */
function runs(holidays: string): string[] {
  const off = new Set(holidays.split(" ").map((day) => `2027-${day}`));
  const found: string[][] = [];
  let run: string[] = [];
  for (let at = Date.parse("2027-01-01"); at <= Date.parse("2028-01-01"); at += DAY_MS) {
    const day = new Date(at).toISOString().slice(0, 10);
    const weekday = new Date(at).getUTCDay();
    if (off.has(day) || weekday === 0 || weekday === 6) run.push(day);
    else {
      if (run.length >= 3) found.push(run);
      run = [];
    }
  }
  return found.map((days) => `${days[0]} ${days.at(-1)}`);
}

const at = (local: string) => Date.parse(`${local}+05:30`);
const coming = (local: string, ahead?: number) => comingBreak(at(local), ahead)?.slug ?? null;

describe("the breaks of 2027", () => {
  test("are every run of three days off in the state's list, but for Bakrid, whose day hangs on the moon", () => {
    const listed = HOLIDAY_BREAKS.map(({ first_day, last_day }) => `${first_day} ${last_day}`);
    expect(runs(`${GENERAL} ${OPTIONAL}`).filter((run) => run !== "2027-05-15 2027-05-17")).toEqual(listed);
    expect(runs(`${GENERAL} ${OPTIONAL}`)).toHaveLength(listed.length + 1);
  });

  test("has Dasara only with the optional holiday", () => {
    expect(runs(GENERAL)).not.toContain("2027-10-07 2027-10-10");
  });
});

describe("comingBreak", () => {
  test("starts 21 days before the first day, or as many as asked, at midnight in India", () => {
    expect(coming("2026-12-23T23:59:59")).toBeNull();
    expect(coming("2026-12-24T00:00:00")).toBe("sankranti-2027");
    expect(coming("2026-12-30T23:59:59", 14)).toBeNull();
    expect(coming("2026-12-31T00:00:00", 14)).toBe("sankranti-2027");
  });

  test("holds from the first day to the last minute of the last day, and not after", () => {
    expect(coming("2027-01-14T00:00:00")).toBe("sankranti-2027");
    expect(coming("2027-01-17T23:59:59")).toBe("sankranti-2027");
    expect(coming("2027-01-18T00:00:00")).toBeNull();
  });

  test("names the nearer of two breaks, then the next one", () => {
    expect(coming("2027-03-28T23:59:59")).toBe("good-friday-2027");
    expect(coming("2027-03-29T00:00:00")).toBe("jagjivan-ram-jayanti-2027");
  });

  test("goes quiet when the list has run out", () => {
    expect(coming("2027-10-31T23:59:59")).toBe("deepavali-2027");
    for (const day of ["2027-11-01", "2027-12-31", "2028-01-01", "2028-01-14"]) expect(coming(`${day}T09:00:00`)).toBeNull();
  });
});

test("breakOn finds the break of a day, only once it is near", () => {
  const on = (day: string, local: string) => breakOn(day, at(local))?.name ?? null;
  expect(on("2027-01-14", "2026-12-24T09:00:00")).toBe("Sankranti");
  expect(on("2027-01-17", "2027-01-17T09:00:00")).toBe("Sankranti");
  expect(on("2027-01-13", "2027-01-10T09:00:00")).toBeNull();
  expect(on("2027-01-18", "2027-01-10T09:00:00")).toBeNull();
  expect(on("2027-01-16", "2026-12-23T09:00:00")).toBeNull();
  // Good Friday comes first, and the next break is near enough as well.
  expect(on("2027-04-04", "2027-03-20T09:00:00")).toBe("Jagjivan Ram Jayanti");
});

test("a break that has begun starts today", () => {
  const sankranti = findBreak("sankranti-2027");
  if (!sankranti) throw new Error("no Sankranti");
  const from = (local: string) => breakDays(sankranti, at(local));
  expect(from("2027-01-02T09:00:00")).toEqual({ from: "2027-01-14", to: "2027-01-17" });
  expect(from("2027-01-15T00:10:00")).toEqual({ from: "2027-01-15", to: "2027-01-17" });
  expect(from("2027-01-17T23:59:00")).toEqual({ from: "2027-01-17", to: "2027-01-17" });
  expect(findBreak("2027-01-14")).toBeNull();
});
