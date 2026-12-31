import { EVENT_KEYS, type EventName, forbiddenKey, safeProps } from "./events";

describe("forbiddenKey", () => {
  it.each([
    "lat",
    "lng",
    "latitude",
    "longitude",
    "location",
    "userLocation",
    "geo_hash",
    "gps",
    "coords",
    "address",
    "area",
    "city",
    "venue_area",
    "handle",
    "plan_handle",
    "username",
    "user_id",
    "userId",
    "person_id",
    "distinctId",
    "phone",
    "phone_hash",
    "email",
    "first_name",
    "name",
  ])("refuses %s", (key) => {
    expect(forbiddenKey({ [key]: "x" })).toBe(key);
  });

  it.each(["event_id", "plan_id", "groups_enabled", "source", "count", "platform"])("allows %s", (key) => {
    expect(forbiddenKey({ [key]: "x" })).toBeNull();
  });

  it("finds the key inside a nested object", () => {
    expect(forbiddenKey({ event_id: "a", extra: { lat: 12.9 } })).toBe("extra.lat");
  });
});

describe("the event registry", () => {
  const names = Object.keys(EVENT_KEYS) as EventName[];

  // go_tapped and im_here_tapped left with go-together.
  it("has the guide funnel", () => {
    expect(names).toEqual(expect.arrayContaining(["event_viewed", "book_tapped", "event_saved", "host_followed", "review_posted"]));
  });

  it.each(names)("%s declares no location, handle or person property", (name) => {
    const bad = EVENT_KEYS[name].filter((key) => forbiddenKey({ [key]: 1 }) !== null);
    expect(bad).toEqual([]);
  });
});

describe("safeProps", () => {
  it("passes the declared properties through", () => {
    const viewed = { event_id: "abc123", host_id: "org-1", from: "home" } as const;
    expect(safeProps("event_viewed", viewed)).toEqual(viewed);
  });

  it("drops a property the event does not declare", () => {
    expect(safeProps("event_viewed", { event_id: "abc123", surprise: "x" } as never)).toEqual({ event_id: "abc123" });
  });

  it("refuses the whole event when a location-like key is present", () => {
    expect(safeProps("event_viewed", { event_id: "abc123", lat: 12.9 } as never)).toBeNull();
    expect(safeProps("event_viewed", { event_id: "abc123", handle: "x" } as never)).toBeNull();
    expect(safeProps("event_viewed", { event_id: "abc123", user_id: "x" } as never)).toBeNull();
  });

  it("leaves out what has no value", () => {
    expect(safeProps("event_viewed", { event_id: "abc123", host_id: null, from: "reel" })).toEqual({ event_id: "abc123", from: "reel" });
    expect(safeProps("book_tapped", { event_id: "abc123", host_id: null, from: "link" })).toEqual({ event_id: "abc123", from: "link" });
  });

  it("scrubs what was typed in the search box", () => {
    expect(safeProps("searched", { text: "trek, mail asha@example.com", results: 0, opened: false })).toEqual({
      text: "trek, mail [email]",
      results: 0,
      opened: false,
    });
  });

  it("scrubs a phone number that ends up in a string value", () => {
    expect(safeProps("event_shared", { event_id: "call +1 555-0142 now", draft: "ask", named: true, language: "hi" })).toEqual({
      event_id: "call [phone] now",
      draft: "ask",
      named: true,
      language: "hi",
    });
  });
});
