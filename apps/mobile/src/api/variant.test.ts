import { allowSeedNumbers, showsRealMap } from "./variant";

describe("allowSeedNumbers", () => {
  // The store reviewer signs in on the production build with REVIEWER_PHONE, which the server only accepts in the 555-01xx range.
  it("is on in every build, so the store reviewer can type the review number", () => {
    for (const variant of ["development", "e2e", "preview", "production"]) expect(allowSeedNumbers(variant)).toBe(true);
  });
});

describe("showsRealMap", () => {
  it("needs a Maps key on Android and none on iOS", () => {
    expect(showsRealMap("android", "production", true)).toBe(true);
    expect(showsRealMap("android", "development", false)).toBe(false);
    expect(showsRealMap("ios", "development", false)).toBe(true);
  });

  it("is off in the e2e build, so the flows see the static card on both phones", () => {
    expect(showsRealMap("android", "e2e", true)).toBe(false);
    expect(showsRealMap("ios", "e2e", false)).toBe(false);
  });
});
