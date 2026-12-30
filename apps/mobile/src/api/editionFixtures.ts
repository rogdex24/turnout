import type { Edition } from "@turnout/contract/editions";
import { EVENTS } from "./eventFixtures";

const LINES = [
  "One room and seats in rows, so nobody can tell who came with whom.",
  "A made-up line: it starts on time and ends early enough for the last train.",
  "Short sets, and a break after each one to look around.",
  "Free, and people walk in through the evening.",
  "Outdoors, with standing room at the back.",
];

/** A weekly edition of the five fixture events. The lines are invented. */
export function editionFixture(overrides: Partial<Edition> = {}): Edition {
  return {
    slug: "weekend-2026-10-30",
    url: "https://example.com/picks/weekend-2026-10-30",
    kind: "weekly",
    title: null,
    intro: "Five rooms that are easy to walk into alone.",
    first_day: "2026-10-30",
    last_day: "2026-11-01",
    picked: 5,
    items: EVENTS.map((event, index) => ({ event, line: LINES[index] ?? "A made-up line." })),
    ...overrides,
  };
}

export const collectionFixture = (overrides: Partial<Edition> = {}): Edition =>
  editionFixture({ slug: "festival-of-lamps", kind: "collection", title: "Festival of lamps", intro: null, ...overrides });
