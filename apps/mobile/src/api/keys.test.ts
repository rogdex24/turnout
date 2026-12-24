import { isPersistedKey, keyStartsWith, queryKeys, STALE_TIMES } from "./keys";

describe("query keys", () => {
  it("gives every key a stale time through its prefix", () => {
    const keys = [
      queryKeys.me(),
      queryKeys.config(),
      queryKeys.areas(),
      queryKeys.eventsList({ area: "Bandra" }),
      queryKeys.eventsList({ lat: 17.385, lng: 78.487 }),
      queryKeys.eventsSearch("jazz"),
      queryKeys.eventDetail("abc"),
      queryKeys.saves(),
      queryKeys.follows(),
      queryKeys.organiser("o1"),
      queryKeys.reviews("abc"),
      queryKeys.reels(),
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
    expect(staleFor(queryKeys.areas())).toBe(24 * 60 * minute);
  });

  it("persists only the allowlist", () => {
    expect(isPersistedKey(queryKeys.me())).toBe(true);
    expect(isPersistedKey(queryKeys.config())).toBe(true);
    expect(isPersistedKey(queryKeys.areas())).toBe(true);
    expect(isPersistedKey(queryKeys.eventsList({ area: "Bandra" }))).toBe(true);
    // The person's own place is in the key, so that list never reaches the disk.
    expect(isPersistedKey(queryKeys.eventsList({ lat: 17.385, lng: 78.487 }))).toBe(false);
    // Nor what was typed in the search box.
    expect(isPersistedKey(queryKeys.eventsSearch("jazz"))).toBe(false);
    expect(isPersistedKey(queryKeys.saves())).toBe(true);
    expect(isPersistedKey(queryKeys.follows())).toBe(true);
    expect(isPersistedKey(queryKeys.eventDetail("abc"))).toBe(false);
    expect(isPersistedKey(queryKeys.reviews("abc"))).toBe(false);
    expect(isPersistedKey(["something", "new"])).toBe(false);
  });
});
