import { storeLink, updateRequired } from "./appVersion";

describe("updateRequired", () => {
  test.each([
    ["0.1.0", "1.0.0", true],
    ["1.9.0", "1.10.0", true],
    ["1.10.0", "1.9.0", false],
    ["1.0.0", "1.0.0", false],
    ["2.0.0", "1.0.0", false],
  ])("installed %s, minimum %s: %s", (installed, minimum, expected) => {
    expect(updateRequired(installed, minimum)).toBe(expected);
  });

  test.each([
    [null, "1.0.0"],
    [undefined, "1.0.0"],
    ["0.1.0", undefined],
    ["0.1.0", null],
    ["0.1.0", ""],
    ["0.1.0", "soon"],
    ["0.1", "1.0.0"],
  ])("never blocks when a version is unknown: installed %s, minimum %s", (installed, minimum) => {
    expect(updateRequired(installed, minimum)).toBe(false);
  });
});

describe("storeLink", () => {
  test("Android opens the Play listing for this package", () => {
    expect(storeLink("android", "com.turnout.app")).toBe("https://play.google.com/store/apps/details?id=com.turnout.app");
  });

  test("there is no link on iOS or without a package", () => {
    expect(storeLink("ios", "com.turnout.app")).toBeNull();
    expect(storeLink("android", null)).toBeNull();
  });
});
