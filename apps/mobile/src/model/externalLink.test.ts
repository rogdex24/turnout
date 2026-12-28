import { mapAppUrl, mapsUrl, safeWebUrl } from "./externalLink";

describe("safeWebUrl", () => {
  it("passes web addresses through as written", () => {
    expect(safeWebUrl("https://example.com/tickets/monsoon-theory")).toBe("https://example.com/tickets/monsoon-theory");
    expect(safeWebUrl("http://example.com/a?b=1")).toBe("http://example.com/a?b=1");
  });

  it("trims the address", () => {
    expect(safeWebUrl("  https://example.com/x  ")).toBe("https://example.com/x");
  });

  it.each([
    "javascript:alert(1)",
    "intent://scan/#Intent;scheme=zxing;end",
    "tel:+910000000100",
    "file:///etc/passwd",
    "turnout://show/x",
    "//example.com/x",
    "example.com/x",
    "",
    "   ",
  ])("refuses %p", (value) => {
    expect(safeWebUrl(value)).toBeNull();
  });

  it("refuses null and undefined", () => {
    expect(safeWebUrl(null)).toBeNull();
    expect(safeWebUrl(undefined)).toBeNull();
  });
});

describe("links to a map", () => {
  const at = { lat: 17.44, lng: 78.37 };

  it("mapsUrl is the keyless Google Maps link on the point", () => {
    expect(mapsUrl(at)).toBe("https://www.google.com/maps/search/?api=1&query=17.44%2C78.37");
  });

  it("opens the phone's own map app with the venue's name on the point", () => {
    expect(mapAppUrl(at, "Tea & Co (Annexe)", "android")).toBe("geo:17.44,78.37?q=17.44,78.37(Tea%20%26%20Co%20Annexe)");
    expect(mapAppUrl(at, "Tea & Co (Annexe)", "ios")).toBe("https://maps.apple.com/?ll=17.44,78.37&q=Tea%20%26%20Co%20(Annexe)");
  });
});
