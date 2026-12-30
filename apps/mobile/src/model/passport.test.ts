import { passportCounts, stampDate, stampDay, stampRows } from "./passport";
import { passportFixture } from "./passportFixtures";

it("takes the day in India, also of an evening past midnight there", () => {
  expect(stampDay({ startsAt: "2026-10-16T19:00:00.000Z" })).toBe("2026-10-17");
  expect(stampDate({ startsAt: "2026-10-16T19:00:00.000Z" })).toBe("Sat 17 Oct 2026");
});

it("counts the kinds and the parts of the city, and leaves out what is not known or is only one", () => {
  const stamps = passportFixture();
  expect(passportCounts(stamps)).toEqual({ evenings: 12, kinds: 10, areas: 11 });
});

it("puts two to a row, newest first, with the odd one last", () => {
  const ids = (count: number, across: number) => stampRows(passportFixture(count), across).map((row) => row.map((s) => s.eventId));
  expect(ids(3, 2)).toEqual([["ev-1", "ev-2"], ["ev-3"]]);
  expect(ids(1, 2)).toEqual([["ev-1"]]);
  expect(ids(2, 1)).toEqual([["ev-1"], ["ev-2"]]);
  expect(ids(0, 2)).toEqual([]);
});
