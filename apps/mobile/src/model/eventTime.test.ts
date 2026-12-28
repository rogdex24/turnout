import {
  eventStarted,
  formatDayRange,
  formatEventDay,
  formatEventShort,
  formatEventTime,
  formatEventWhen,
  formatPrice,
  parseLocal,
  priceFrom,
} from "./eventTime";

describe("parseLocal", () => {
  it("reads a timed value with an offset", () => {
    expect(parseLocal("2026-11-07T19:00:00+05:30")).toEqual({ year: 2026, month: 11, day: 7, hour: 19, minute: 0, dateOnly: false });
  });

  it("reads a date-only value", () => {
    expect(parseLocal("2026-11-07")).toEqual({ year: 2026, month: 11, day: 7, hour: 0, minute: 0, dateOnly: true });
  });

  it("returns null for anything else", () => {
    expect(parseLocal("")).toBeNull();
    expect(parseLocal("next Saturday")).toBeNull();
    expect(parseLocal("2026-13-40T99:00:00+05:30")).toBeNull();
  });
});

describe("show time text", () => {
  it("writes the day with its weekday", () => {
    expect(formatEventDay("2026-11-07T19:00:00+05:30")).toBe("Sat 7 Nov");
    expect(formatEventDay("2026-12-01")).toBe("Tue 1 Dec");
  });

  it("writes the time on a 12 hour clock", () => {
    expect(formatEventTime("2026-11-07T19:00:00+05:30")).toBe("7:00 PM");
    expect(formatEventTime("2026-11-07T00:05:00+05:30")).toBe("12:05 AM");
    expect(formatEventTime("2026-11-07T12:30:00+05:30")).toBe("12:30 PM");
  });

  it("has no time for a date-only show", () => {
    expect(formatEventTime("2026-11-07")).toBeNull();
    expect(formatEventWhen("2026-11-07")).toBe("Sat 7 Nov");
  });

  it("joins day and time with a comma, never a middle dot", () => {
    expect(formatEventWhen("2026-11-07T19:00:00+05:30")).toBe("Sat 7 Nov, 7:00 PM");
  });

  it("falls back to the raw text when it cannot be read", () => {
    expect(formatEventWhen("soon")).toBe("soon");
  });
});

describe("formatPrice", () => {
  const base = { is_free: false, price_min: null, price_max: null, currency: "INR" };

  it("says Free", () => {
    expect(formatPrice({ ...base, is_free: true })).toBe("Free");
  });

  it("writes one price or a range", () => {
    expect(formatPrice({ ...base, price_min: 499, price_max: 499 })).toBe("₹499");
    expect(formatPrice({ ...base, price_min: 499, price_max: null })).toBe("₹499");
    expect(formatPrice({ ...base, price_min: 499, price_max: 1499 })).toBe("₹499 to ₹1,499");
  });

  it("groups lakhs the Indian way", () => {
    expect(formatPrice({ ...base, price_min: 125000, price_max: 125000 })).toBe("₹1,25,000");
  });

  it("is null when the price is unknown", () => {
    expect(formatPrice(base)).toBeNull();
  });

  it("names another currency", () => {
    expect(formatPrice({ ...base, currency: "USD", price_min: 20, price_max: 20 })).toBe("USD 20");
  });
});

describe("priceFrom", () => {
  const base = { is_free: false, currency: "INR" };

  it("gives the lowest price and says when there is a range", () => {
    expect(priceFrom({ ...base, price_min: 1499, price_max: 2999 })).toEqual({ amount: "₹1,499", isRange: true });
    expect(priceFrom({ ...base, price_min: 500, price_max: 500 })).toEqual({ amount: "₹500", isRange: false });
    expect(priceFrom({ ...base, price_min: 500, price_max: null })).toEqual({ amount: "₹500", isRange: false });
    expect(priceFrom({ ...base, price_min: null, price_max: 800 })).toEqual({ amount: "₹800", isRange: false });
  });

  it("reads the tickets when the source lists them, and an older server's answer without", () => {
    const from = (...tickets: [string, number][]) =>
      priceFrom({ ...base, price_min: 1, price_max: null, tickets: tickets.map(([name, price]) => ({ name, price, sold_out: false })) });
    expect(from(["Female", 1999], ["Male", 2999])).toEqual({ amount: "Prices differ", isRange: false, words: true });
    expect(from(["General", 799], ["VIP", 3999])).toEqual({ amount: "₹799", isRange: true });
    expect(from(["General", 500], ["Group of 4", 1800])).toEqual({ amount: "₹500", isRange: false });
    expect(from(["Couple entry", 4499])).toEqual({ amount: "See tickets", isRange: false, words: true });
    const gone = [{ name: "RSVP", price: 0, sold_out: true }];
    expect(priceFrom({ ...base, is_free: true, price_min: 0, price_max: null, tickets: gone })).toEqual({
      amount: "Sold out",
      isRange: false,
      words: true,
    });
    expect(from()).toEqual({ amount: "₹1", isRange: false });
  });

  it("reads a free show and a show with no price", () => {
    expect(priceFrom({ ...base, is_free: true, price_min: null, price_max: null })).toEqual({ amount: "Free", isRange: false });
    expect(priceFrom({ ...base, price_min: null, price_max: null })).toBeNull();
  });
});

describe("formatEventShort", () => {
  it("writes the weekday and the clock, or the day for a date-only show", () => {
    expect(formatEventShort("2026-11-07T19:00:00+05:30")).toBe("Sat 7:00 PM");
    expect(formatEventShort("2026-11-07")).toBe("Sat 7 Nov");
    expect(formatEventShort("soon")).toBe("soon");
  });
});

describe("eventStarted", () => {
  const at = (iso: string) => Date.parse(iso);
  it("turns at the start time", () => {
    const event = { starts_at: "2026-10-30T14:30:00.000Z", starts_at_local: "2026-10-30T20:00:00+05:30" };
    expect(eventStarted(event, at("2026-10-30T14:29:59Z"))).toBe(false);
    expect(eventStarted(event, at("2026-10-30T14:30:00Z"))).toBe(true);
  });
  it("reads the local time when there is no instant, and a bare date from the start of that day in India", () => {
    expect(eventStarted({ starts_at: null, starts_at_local: "2026-10-30T20:00:00+05:30" }, at("2026-10-30T14:31:00Z"))).toBe(true);
    expect(eventStarted({ starts_at: null, starts_at_local: "2026-10-30" }, at("2026-10-29T18:29:00Z"))).toBe(false);
    expect(eventStarted({ starts_at: null, starts_at_local: "2026-10-30" }, at("2026-10-29T18:30:00Z"))).toBe(true);
  });
  it("treats a time it cannot read as not started, so Book and Save stay", () => {
    expect(eventStarted({ starts_at: null, starts_at_local: "soon" }, at("2030-01-01T00:00:00Z"))).toBe(false);
  });
});

describe("formatDayRange", () => {
  it("names the month once, both when they differ, and one day alone", () => {
    expect(formatDayRange("2027-01-14", "2027-01-17")).toBe("Thu 14 to Sun 17 Jan");
    expect(formatDayRange("2027-01-14", "2027-01-17", false)).toBe("14 to 17 Jan");
    expect(formatDayRange("2027-07-31", "2027-08-02")).toBe("Sat 31 Jul to Mon 2 Aug");
    expect(formatDayRange("2027-01-17", "2027-01-17")).toBe("Sun 17 Jan");
    expect(formatDayRange("2027-01-17", "2027-01-17", false)).toBe("17 Jan");
  });
});
