import { clampLeave, defaultLeave, type Leave, leaveCard, leaveRange, leaveSlots, leaveStart, leaveWords } from "./leaveTime";

const at = (local: string) => Date.parse(`${local}:00+05:30`);
const event = (starts: string, over: { ends_at?: string | null; is_all_day?: boolean } = {}) => ({
  starts_at: starts.includes("T") ? new Date(starts).toISOString() : null,
  starts_at_local: starts,
  ends_at: null,
  is_all_day: false,
  ...over,
});
const EIGHT = at("2026-10-30T20:00");
const DAY_BEFORE = at("2026-10-29T10:00");

describe("the start someone can leave for", () => {
  it("is a start with a clock time", () => {
    expect(leaveStart(event("2026-10-30T20:00:00+05:30"))).toBe(EIGHT);
    expect(leaveStart(event("2026-10-30T20:00:00+05:30", { ends_at: "2026-10-31T05:00:00+05:30" }))).toBe(EIGHT);
    expect(leaveStart(event("2026-10-31T00:15:00+05:30"))).toBe(at("2026-10-31T00:15"));
  });

  it.each([
    ["only the day is known", event("2026-10-30")],
    ["midnight stands for no time", event("2026-10-30T00:00:00+05:30")],
    ["it is all day", event("2026-10-30T10:00:00+05:30", { is_all_day: true })],
    ["it goes on for days", event("2026-10-30T16:00:00+05:30", { ends_at: "2026-10-31T13:00:00+05:30" })],
    ["the time cannot be read", event("soon")],
  ])("is none when %s", (_why, given) => expect(leaveStart(given)).toBeNull());

  it("holds for a time already set when the listing later says the event goes on for days, and not for another start", () => {
    const fair = event("2026-10-30T20:00:00+05:30", { ends_at: "2026-11-01T20:00:00+05:30" });
    expect(leaveStart(fair, { start: EIGHT, at: EIGHT - 1 })).toBe(EIGHT);
    expect(leaveStart(fair, { start: EIGHT - 60 * 60_000, at: EIGHT - 65 * 60_000 })).toBeNull();
  });

  it("stays the one they agreed to when the listing keeps the day and loses the clock time, and not on another day", () => {
    const stored: Leave = { start: EIGHT, at: at("2026-10-30T19:15") };
    const lost = (day: string) => ({ ...event(day), starts_at: null, is_all_day: true });
    expect(leaveStart(lost("2026-10-30"), stored)).toBe(EIGHT);
    expect(leaveStart(lost("2026-10-31"), stored)).toBeNull();
    // Saved writes such a day as its midnight.
    expect(leaveStart(event("2026-10-30T00:00:00+05:30", { is_all_day: true }), stored)).toBe(EIGHT);
    // A start at midnight sharp is hours away, and the server tells members of it.
    expect(leaveStart(event("2026-10-30T00:00:00+05:30"), stored)).toBeNull();
  });
});

describe("the times offered", () => {
  it("run by quarter hours from 4 hours to 15 minutes before", () => {
    const slots = leaveSlots(EIGHT);
    expect([slots[0], slots.at(-1), slots.length]).toEqual([at("2026-10-30T16:00"), at("2026-10-30T19:45"), 16]);
    // A start off the quarter hour stays inside both ends.
    const odd = leaveSlots(at("2026-10-30T19:50"));
    expect([odd[0], odd.at(-1)]).toEqual([at("2026-10-30T16:00"), at("2026-10-30T19:30")]);
  });

  it("begin at 45 minutes before, on the quarter hour at or before that", () => {
    expect(defaultLeave(EIGHT)).toBe(at("2026-10-30T19:15"));
    expect(defaultLeave(at("2026-10-30T19:50"))).toBe(at("2026-10-30T19:00"));
  });

  it("are never in the past, and end when the last has come", () => {
    expect(leaveRange(EIGHT, at("2026-10-30T19:20"))).toEqual({ earliest: at("2026-10-30T19:30"), latest: at("2026-10-30T19:45") });
    expect(leaveRange(EIGHT, at("2026-10-30T19:30"))?.earliest).toBe(at("2026-10-30T19:45"));
    expect(leaveRange(EIGHT, at("2026-10-30T19:45"))).toBeNull();
    expect(leaveRange(EIGHT, EIGHT)).toBeNull();
    const range = leaveRange(EIGHT, at("2026-10-30T19:20"));
    expect(range && clampLeave(defaultLeave(EIGHT), range)).toBe(at("2026-10-30T19:30"));
    expect(range && clampLeave(EIGHT, range)).toBe(at("2026-10-30T19:45"));
  });
});

describe("the card", () => {
  const stored: Leave = { start: EIGHT, at: at("2026-10-30T19:15") };

  it("asks, then shows the time until it comes, and does not ask again after", () => {
    expect(leaveCard(EIGHT, undefined, DAY_BEFORE)).toEqual({ kind: "ask", was: null });
    expect(leaveCard(EIGHT, stored, DAY_BEFORE)).toEqual({ kind: "set", at: stored.at });
    expect(leaveCard(EIGHT, stored, stored.at)).toBeNull();
  });

  it("keeps a time while the start moves by less than 15 minutes from the one it was set for, however many moves that took", () => {
    const set = { kind: "set", at: stored.at };
    for (const start of ["20:14", "19:46"]) expect(leaveCard(at(`2026-10-30T${start}`), stored, DAY_BEFORE)).toEqual(set);
    for (const start of ["20:15", "19:45"])
      expect(leaveCard(at(`2026-10-30T${start}`), stored, DAY_BEFORE)).toEqual({ kind: "ask", was: EIGHT });
  });

  it("asks again when even a small move leaves the time after the start", () => {
    const late: Leave = { start: EIGHT, at: at("2026-10-30T19:55") };
    expect(leaveCard(at("2026-10-30T19:50"), late, DAY_BEFORE)).toEqual({ kind: "ask", was: EIGHT });
  });

  it("asks again when the start moved, and says from when", () => {
    expect(leaveCard(at("2026-10-30T21:00"), stored, DAY_BEFORE)).toEqual({ kind: "ask", was: EIGHT });
  });

  it("is not there with no start to go by, or no time left", () => {
    expect(leaveCard(null, stored, DAY_BEFORE)).toBeNull();
    expect(leaveCard(EIGHT, undefined, at("2026-10-30T19:50"))).toBeNull();
  });
});

describe("the words", () => {
  it("name the day only when midnight lies between leaving and the start", () => {
    expect(leaveWords(at("2026-10-30T19:15"), EIGHT)).toEqual({ time: "7:15 PM", day: null });
    const late = at("2026-10-31T00:15");
    expect(leaveWords(defaultLeave(late), late)).toEqual({ time: "11:30 PM", day: "Fri 30 Oct" });
    expect(leaveWords(at("2026-10-31T00:00"), late)).toEqual({ time: "12:00 AM", day: "Sat 31 Oct" });
  });

  it("are Indian time in any zone", () => {
    const zone = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      expect(leaveWords(defaultLeave(EIGHT), EIGHT).time).toBe("7:15 PM");
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});
