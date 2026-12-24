import {
  ACTIVITY_CHIPS,
  clearFilters,
  DEFAULT_HOME_FILTERS,
  filterNames,
  isNarrowed,
  toEventFilters,
  toggleActivity,
  weekendRange,
} from "./homeFilters";

// IST wall-clock times as instants. 2026-10-26 is a Monday.
const at = (local: string) => Date.parse(`${local}+05:30`);

describe("weekendRange", () => {
  it.each([
    ["Monday", "2026-10-26T09:00:00", "2026-10-30", "2026-11-01"],
    ["Thursday night", "2026-10-29T23:30:00", "2026-10-30", "2026-11-01"],
    ["Friday", "2026-10-30T10:00:00", "2026-10-30", "2026-11-01"],
    ["Saturday", "2026-10-31T18:00:00", "2026-10-31", "2026-11-01"],
    ["Sunday", "2026-11-01T20:00:00", "2026-11-01", "2026-11-01"],
  ])("on %s it is %s to %s in IST", (_day, local, from, to) => {
    expect(weekendRange(at(local))).toEqual({ from, to });
  });

  it("reads the day in India, not in UTC", () => {
    // 00:30 IST on Friday is still Thursday in UTC.
    expect(weekendRange(at("2026-10-30T00:30:00")).from).toBe("2026-10-30");
    // 01:00 IST on Monday is still Sunday in UTC; it is the next weekend already.
    expect(weekendRange(at("2026-11-02T01:00:00"))).toEqual({ from: "2026-11-06", to: "2026-11-08" });
  });
});

describe("toEventFilters", () => {
  const now = at("2026-10-27T12:00:00");

  it("sends nothing for upcoming with no chips", () => {
    expect(toEventFilters(DEFAULT_HOME_FILTERS, now)).toEqual({});
  });

  it("sends the weekend dates, the area and each chip as its facet", () => {
    expect(
      toEventFilters(
        { window: "weekend", area: "hitec-city", near: null, solo: true, beginner: true, welcoming: true, activity: "running" },
        now,
      ),
    ).toEqual({
      from: "2026-10-30",
      to: "2026-11-01",
      area: "hitec-city",
      audience: "solo-friendly",
      skill: "beginner",
      newcomer_friendly: "1",
      activity: "running",
    });
  });

  it("asks for 5 km around the person for Near me, soonest first, and does not say how good the reading was", () => {
    expect(toEventFilters({ ...DEFAULT_HOME_FILTERS, near: { lat: 17.385, lng: 78.487, exact: false } }, now)).toEqual({
      lat: 17.385,
      lng: 78.487,
      radius_km: 5,
      sort: "time",
    });
  });
});

describe("filterNames", () => {
  it("names the filters in use and never says what they are set to", () => {
    expect(filterNames(DEFAULT_HOME_FILTERS)).toEqual([]);
    const all = { window: "weekend", area: "kondapur", near: { lat: 17.45, lng: 78.39, exact: true }, activity: "pottery" } as const;
    expect(filterNames({ ...all, solo: true, beginner: true, welcoming: true })).toEqual([
      "weekend",
      "area",
      "near",
      "solo",
      "beginner",
      "welcoming",
      "activity",
    ]);
  });
});

describe("chip rules", () => {
  it("keeps one activity at a time and clears it on a second tap", () => {
    const running = toggleActivity(DEFAULT_HOME_FILTERS, "running");
    expect(running.activity).toBe("running");
    expect(toggleActivity(running, "quiz").activity).toBe("quiz");
    expect(toggleActivity(running, "running").activity).toBeNull();
  });

  it("clears the area and chips but keeps the window", () => {
    const narrowed = { ...DEFAULT_HOME_FILTERS, window: "weekend" as const, welcoming: true };
    expect(isNarrowed(narrowed)).toBe(true);
    expect(clearFilters(narrowed)).toEqual({ ...DEFAULT_HOME_FILTERS, window: "weekend" });
    expect(isNarrowed(clearFilters(narrowed))).toBe(false);
    expect(isNarrowed({ ...DEFAULT_HOME_FILTERS, window: "weekend" })).toBe(false);
    const near = { ...DEFAULT_HOME_FILTERS, near: { lat: 17.385, lng: 78.487, exact: true } };
    expect(isNarrowed(near)).toBe(true);
    expect(clearFilters(near)).toEqual(DEFAULT_HOME_FILTERS);
  });

  it("offers the activity tags in vocabulary order", () => {
    expect(ACTIVITY_CHIPS[0]).toEqual({ slug: "running", label: "Running" });
    expect(ACTIVITY_CHIPS.every((chip) => chip.slug.length > 0)).toBe(true);
  });
});
