import { askLanguage, keepAskLanguage, memoryKv, PREF_KEYS } from "./prefs";

test("the question in Share is in English until another language is picked, and for a value this app does not know", () => {
  const prefs = memoryKv();
  expect(askLanguage(prefs)).toBe("en");
  keepAskLanguage(prefs, "te");
  expect(askLanguage(prefs)).toBe("te");
  prefs.set(PREF_KEYS.askLanguage, "fr");
  expect(askLanguage(prefs)).toBe("en");
  keepAskLanguage(prefs, "hi");
  prefs.clearAll();
  expect(askLanguage(prefs)).toBe("en");
});
