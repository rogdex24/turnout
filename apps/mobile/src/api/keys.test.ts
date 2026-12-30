import { isPersistedKey, keyStartsWith, queryKeys, STALE_TIMES } from "./keys";

describe("query keys", () => {
  it("gives every key a stale time through its prefix", () => {
    const keys = [
      queryKeys.me(),
      queryKeys.config(),
      queryKeys.eventsHome(),
      queryKeys.eventsList({ area: "Bandra" }),
      queryKeys.eventsSearch("jazz"),
      queryKeys.eventDetail("abc"),
      queryKeys.saves(),
      queryKeys.follows(),
      queryKeys.organiser("o1"),
      queryKeys.reviews("abc"),
      queryKeys.reels(),
      queryKeys.passport(),
      queryKeys.locationAccess(),
    ];
    for (const key of keys) {
      expect(STALE_TIMES.some(({ prefix }) => keyStartsWith(key, prefix))).toBe(true);
    }
  });

  it("uses the stale times from the plan", () => {
    const minute = 60_000;
    const staleFor = (key: readonly unknown[]) => STALE_TIMES.find(({ prefix }) => keyStartsWith(key, prefix))?.staleTime;
    expect(staleFor(queryKeys.me())).toBe(5 * minute);
    expect(staleFor(queryKeys.config())).toBe(60 * minute);
    expect(staleFor(queryKeys.eventsList({}))).toBe(5 * minute);
    expect(staleFor(queryKeys.eventDetail("x"))).toBe(minute);
    expect(staleFor(queryKeys.eventsHome())).toBe(5 * minute);
    // A place's page has the events near it, and the list of places has none.
    expect(staleFor(queryKeys.place("x"))).toBe(5 * minute);
    expect(staleFor(queryKeys.places())).toBe(60 * minute);
  });

  it("persists only the allowlist", () => {
    expect(isPersistedKey(queryKeys.me())).toBe(true);
    expect(isPersistedKey(queryKeys.config())).toBe(true);
    expect(isPersistedKey(queryKeys.eventsHome())).toBe(true);
    expect(isPersistedKey(queryKeys.eventsList({ area: "Bandra" }))).toBe(true);
    // What was typed in the search box never reaches the disk.
    expect(isPersistedKey(queryKeys.eventsSearch("jazz"))).toBe(false);
    expect(isPersistedKey(queryKeys.saves())).toBe(true);
    expect(isPersistedKey(queryKeys.follows())).toBe(true);
    expect(isPersistedKey(queryKeys.eventDetail("abc"))).toBe(true);
    expect(isPersistedKey(queryKeys.reviews("abc"))).toBe(false);
    // Nor does the list of evenings the person went to.
    expect(isPersistedKey(queryKeys.passport())).toBe(false);
    expect(isPersistedKey(["something", "new"])).toBe(false);
  });
});
