import fs from "node:fs";
import path from "node:path";
import { event } from "./event";
import { leave } from "./leave";

/**
 * The copy lint (plan section 6): no word that promises an identity check, and no guilt copy. Reads every .ts and .tsx file under
 * src/copy, subfolders included, as text, and the shared text the app and the site both show (the deletion lists, getting home,
 * what the evening is like, the places, and the public /delete-account page).
 */
const BANNED: [RegExp, string][] = [
  [/\bverified\b/i, "verified"],
  [/\bID[- ]check(ed)?\b/i, "ID check"],
  [/\bKYC\b/, "KYC"],
  [/\bwe(')?ll miss you\b/i, "guilt: we'll miss you"],
  [/\bare you sure you want to (leave|go|quit)\b/i, "guilt: are you sure you want to leave"],
  [/\byou('| wi)ll let .* down\b/i, "guilt: you'll let them down"],
  [/\bdon'?t (leave|abandon) (us|them|your group)\b/i, "guilt: don't leave"],
];

const PRAISE = /\b(hidden gems?|must[- ](visit|see)|best|safe(ty|ly|st)?|recommend(ed|s)?|we (went|visited))\b/i;

const dir = __dirname;
const SHARED = [
  "../../../../packages/contract/app/deletion.ts",
  "../../../../packages/contract/gettingHome.ts",
  "../../../../packages/contract/events.ts",
  "../../../../packages/contract/places.ts",
  "../../../../src/web/site/DeleteAccount.tsx",
];
const files = [
  ...fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)),
  ...SHARED,
];

test.each(files)("%s has no banned copy", (file) => {
  const text = fs.readFileSync(path.join(dir, file), "utf8");
  for (const [pattern, name] of BANNED) expect({ file, name, hit: pattern.test(text) }).toEqual({ file, name, hit: false });
});

/** Nobody on the team has been to a place, so nothing about one may sound like a visit, a rating or a promise. */
test.each(["places.ts", "../../../../packages/contract/places.ts"])("%s praises no place and promises nothing about it", (file) => {
  const text = fs.readFileSync(path.join(dir, file), "utf8");
  expect(PRAISE.exec(text)?.[0]).toBeUndefined();
});

test("food, drinks and taking part are plain facts, with no judgement in them", () => {
  const { foods, alcohols, takingParts } = event.goingAlone;
  const words = [foods, alcohols, takingParts].flatMap((labels) => Object.values(labels));
  expect(words).toEqual([
    "Vegetarian only",
    "Vegetarian food available",
    "No food",
    "No alcohol",
    "Alcohol is served",
    "You can just watch",
    "Everyone joins in",
  ]);
});

test("a reminder to leave says the facts and never that somebody goes alone, with or without a venue", () => {
  const facts = { title: "Tea and Verse", leaves: "7:15 PM", starts: "8:00 PM" };
  expect(leave.reminder.title(facts.title)).toBe("Time to leave for Tea and Verse");
  for (const body of leave.reminder.bodies) {
    expect(body({ ...facts, venue: "Lamp Hall" })).toMatch(/^You said 7:15 PM\. It starts at 8:00 PM at Lamp Hall\. /);
    expect(body({ ...facts, venue: null })).toMatch(/^You said 7:15 PM\. It starts at 8:00 PM\. /);
    expect(body({ ...facts, venue: null })).not.toMatch(/alone|promise|late|miss|should|research|more likely/i);
  }
});

test("the copy lint can fail", () => {
  expect(BANNED.some(([pattern]) => pattern.test("ID-checked members"))).toBe(true);
  expect(BANNED.some(([pattern]) => pattern.test("Nobody is verified here"))).toBe(true);
  expect(PRAISE.test("The best hidden gem in town")).toBe(true);
});
