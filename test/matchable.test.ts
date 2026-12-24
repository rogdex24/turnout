import { describe, expect, test } from "bun:test";
import { isMatchable, type MatchableInput, type MissingItem, missingItems } from "../src/social/model/matchable.js";
import { normalizePhone, phoneFromWhatsApp, phoneLast4 } from "../src/social/model/phone.js";
import { indianMobile } from "./appHelpers.js";

const READY: MatchableInput = {
  phoneVerified: true,
  status: "active",
  firstName: "Asha",
  gender: "woman",
  photoKey: "photos/a/b.jpg",
  handleStatus: "approved",
  banned: false,
};

describe("matchable", () => {
  test("a complete member is matchable", () => {
    expect(missingItems(READY)).toEqual([]);
    expect(isMatchable(READY)).toBe(true);
  });

  const cases: [string, Partial<MatchableInput>, MissingItem[]][] = [
    ["phone not verified", { phoneVerified: false }, ["phone"]],
    ["suspended", { status: "suspended" }, ["account"]],
    ["stopped", { status: "stopped" }, ["account"]],
    ["deleted", { status: "deleted" }, ["account"]],
    ["banned number", { banned: true }, ["account"]],
    ["no name", { firstName: null }, ["name"]],
    ["empty name", { firstName: "" }, ["name"]],
    ["no gender", { gender: null }, ["gender"]],
    ["no photo", { photoKey: null }, ["photo"]],
    ["no handle", { handleStatus: null }, ["handle"]],
    ["handle pending", { handleStatus: "pending" }, ["handle"]],
    ["handle rejected", { handleStatus: "rejected" }, ["handle"]],
    [
      "everything missing, in the order the app asks",
      { phoneVerified: false, status: "suspended", firstName: null, gender: null, photoKey: null, handleStatus: null },
      ["phone", "account", "name", "gender", "photo", "handle"],
    ],
  ];
  for (const [name, change, missing] of cases) {
    test(name, () => {
      const input = { ...READY, ...change };
      expect(missingItems(input)).toEqual(missing);
      expect(isMatchable(input)).toBe(false);
    });
  }
});

describe("phone", () => {
  test("Indian mobiles are accepted in the usual spellings and come out as E.164", () => {
    const ten = indianMobile().slice(3);
    const e164 = `+91${ten}`;
    for (const raw of [
      e164,
      `91${ten}`,
      `0${ten}`,
      ten,
      ` ${ten.slice(0, 5)} ${ten.slice(5)} `,
      `+91 ${ten.slice(0, 5)}-${ten.slice(5)}`,
    ]) {
      expect(normalizePhone(raw)).toBe(e164);
    }
  });

  test("landlines, short numbers and junk are refused, at home and abroad", () => {
    for (const raw of ["+912227000000", "+442071838750", "+88165012345", "+447012345678", "12345", "", "abcdefghij", "+91", "+44"])
      expect(normalizePhone(raw)).toBeNull();
  });

  test("a mobile of another country is accepted with its country code and comes out as E.164", () => {
    // Australia keeps this number for fiction; nobody holds it.
    const e164 = "+61491570006";
    for (const raw of [e164, "+61 491 570 006", "+61 (0)491 570 006", "+610491570006"]) expect(normalizePhone(raw)).toBe(e164);
    expect(normalizePhone("+971 50 000 0000")).toBe("+971500000000");
  });

  test("a second spelling of the same phone is refused, so it cannot be a second member or slip a ban", () => {
    expect(normalizePhone("+52 55 0000 0000")).toBe("+525500000000");
    expect(normalizePhone("+52 1 55 0000 0000")).toBeNull();
    expect(normalizePhone("+55 11 0000 0000")).toBeNull();
    expect(normalizePhone("+54 11 0000 0000")).toBeNull();
  });

  test("a number WhatsApp writes its own way reads as the one we hold", () => {
    expect(phoneFromWhatsApp("5215500000000")).toBe("+525500000000");
    expect(phoneFromWhatsApp("551160000000")).toBe("+5511960000000");
    expect(phoneFromWhatsApp("5511960000000")).toBe("+5511960000000");
    expect(phoneFromWhatsApp(indianMobile().slice(1))).toBe(indianMobile());
  });

  test("a fictional number passes only when written out exactly in the allowlist", () => {
    expect(normalizePhone("+12025550100")).toBeNull();
    expect(normalizePhone("+12025550100", ["+12025550100"])).toBe("+12025550100");
    expect(normalizePhone("+1 202 555 0100", ["+12025550100"])).toBe("+12025550100");
    expect(normalizePhone("+12025550101", ["+12025550100"])).toBeNull();
  });

  test("the last four digits", () => {
    expect(phoneLast4("+12025550123")).toBe("0123");
  });
});
