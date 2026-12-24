import examples from "libphonenumber-js/examples.mobile.json";
import { countryNames } from "@/copy/countries";
import {
  type Country,
  deviceCountry,
  dialCode,
  EMPTY_PHONE,
  findCountries,
  type PhoneDraft,
  phoneLabel,
  phoneNumber,
  phoneProblem,
  phoneProgress,
  readPhone,
} from "./phone";

// Built from parts so this file holds no real-looking number (test/noRealPhones.test.ts).
const FIRST = "98765";
const SECOND = "43210";
const NUMBER = `${FIRST}${SECOND}`;

/** One key at a time, each on top of what the field shows, the way a keyboard and Maestro enter it. */
const typed = (keys: string, country: Country = "IN"): PhoneDraft => {
  let draft = readPhone("", country);
  for (const key of keys) draft = readPhone(draft.text + key, draft.country);
  return draft;
};
const names = (query: string, count: number) =>
  findCountries(query, ["IN"])
    .slice(0, count)
    .map((row) => row.name);

describe("readPhone", () => {
  test("India is where it starts, and its digits group in fives as they are typed", () => {
    expect(EMPTY_PHONE).toEqual({ country: "IN", text: "" });
    expect(typed(FIRST).text).toBe(FIRST);
    expect(typed(`${FIRST}4`).text).toBe(`${FIRST} 4`);
    expect(typed(NUMBER)).toEqual({ country: "IN", text: `${FIRST} ${SECOND}` });
  });

  test("letters and digits past the longest number are not taken", () => {
    expect(readPhone(`${FIRST}ab${SECOND}99`, "IN").text).toBe(`${FIRST} ${SECOND}`);
  });

  test("a pasted +91, 91 or leading 0 goes, and a number that starts with 91 keeps it", () => {
    for (const raw of [`+91 ${FIRST} ${SECOND}`, `91${NUMBER}`, `0${NUMBER}`]) expect(readPhone(raw, "IN").text).toBe(`${FIRST} ${SECOND}`);
    expect(typed("9198765").text).toBe("91987 65");
  });

  test("a full number moves the field to its country and keeps the rest, pasted or typed", () => {
    for (const draft of [readPhone("+12025550104", "IN"), typed("+12025550104")]) {
      expect(draft).toEqual({ country: "US", text: "202 555 0104" });
      expect(phoneNumber(draft)).toBe("+12025550104");
    }
    expect(readPhone("0061 491 570 006", "IN")).toEqual({ country: "AU", text: "491 570 006" });
    expect(readPhone("+61491570006", "AU").country).toBe("AU");
  });

  test("countries that share a code are told apart by the number", () => {
    expect(readPhone("+77710009998", "IN").country).toBe("KZ");
    expect(readPhone("416 555 0123", "US").country).toBe("CA");
  });

  test("a plus and a code nobody has stay as typed and are no number", () => {
    expect(typed("+").text).toBe("+");
    expect(phoneNumber(typed("+999123"))).toBeNull();
  });

  test("digits from a Devanagari or Telugu keyboard read the same", () => {
    const from = (zero: number) => (ascii: string) => [...ascii].map((d) => String.fromCharCode(zero + Number(d))).join("");
    expect(phoneNumber(readPhone(`${from(0x966)(FIRST)} ${from(0xc66)(SECOND)}`, "IN"))).toBe(`+91${NUMBER}`);
  });

  test("every country's example mobile can be typed under its own country, pasted and sent", () => {
    const wrong: string[] = [];
    for (const country of Object.keys(countryNames) as Country[]) {
      const national = (examples as Record<string, string>)[country];
      const e164 = `+${dialCode(country)}${national}`;
      const own = typed(national ?? "", country);
      if (own.country !== country) wrong.push(`${country} became ${own.country}`);
      for (const draft of [own, typed(e164), readPhone(e164, "IN")])
        if (phoneNumber(draft) !== e164) wrong.push(`${country} ${draft.country} ${draft.text}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe("phoneNumber and phoneProblem", () => {
  test.each([
    ["nothing typed", "", "IN", "empty"],
    ["nine digits", NUMBER.slice(0, 9), "IN", "short"],
    ["starts with 5", `5${NUMBER.slice(1)}`, "IN", "wrong"],
    ["a London landline", "2071838750", "GB", "wrong"],
  ] as const)("%s", (_name, text, country, problem) => {
    const draft = readPhone(text, country);
    expect(phoneNumber(draft)).toBeNull();
    expect(phoneProblem(draft)).toBe(problem);
  });

  test("an Indian number needs its length and its first digit only, so a new series works before an update", () => {
    expect(phoneNumber(readPhone(`6${"0".repeat(9)}`, "IN"))).toBe(`+916${"0".repeat(9)}`);
  });

  test("progress runs from nothing to the whole number", () => {
    expect(phoneProgress(EMPTY_PHONE)).toBe(0);
    expect(phoneProgress(typed(FIRST))).toBe(0.5);
    expect(phoneProgress(typed(NUMBER))).toBe(1);
  });
});

test("phoneLabel groups a stored number the way its country does", () => {
  expect(phoneLabel(`+91${NUMBER}`)).toBe(`+91 ${FIRST} ${SECOND}`);
  expect(phoneLabel("+12025550104")).toBe("+1 202 555 0104");
});

test("deviceCountry reads the region of the phone's language setting", () => {
  expect(deviceCountry("en-IN")).toBe("IN");
  expect(deviceCountry("zh-Hans_SG")).toBe("SG");
  expect(deviceCountry("en")).toBeNull();
  expect(deviceCountry("en-ZZ")).toBeNull();
});

describe("findCountries", () => {
  test("with no search it is India, then everyone by name, once each", () => {
    expect(names("", 3)).toEqual(["India", "Afghanistan", "Åland Islands"]);
    expect(findCountries("", ["IN", "AE"])).toHaveLength(Object.keys(countryNames).length);
  });

  test("by name, whatever the accents, by ISO code and by what people call it", () => {
    expect(names("uni", 3)).toEqual(["United Arab Emirates", "United Kingdom", "United States"]);
    expect(names("aland", 1)).toEqual(["Åland Islands"]);
    expect(names("DE", 1)).toEqual(["Germany"]);
    expect(names("uk", 1)).toEqual(["United Kingdom"]);
    expect(names("dubai", 1)).toEqual(["United Arab Emirates"]);
    expect(names("xx", 1)).toEqual([]);
  });

  test("by dial code, with or without the plus, the main country first", () => {
    expect(names("+1", 1)).toEqual(["United States"]);
    expect(names("44", 1)).toEqual(["United Kingdom"]);
    expect(names("+91", 9)).toEqual(["India"]);
  });
});
