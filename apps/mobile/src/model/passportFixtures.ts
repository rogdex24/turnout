import type { PassportStamp } from "@turnout/contract/app/reviews";

const EVENINGS: [title: string, category: string, area: string, day: string][] = [
  ["Board games at the Lamp Room", "community", "jubilee-hills", "2026-12-26"],
  ["Tea and Verse", "theatre", "banjara-hills", "2026-12-12"],
  ["Wheel throwing for beginners", "workshop", "financial-district", "2026-11-28"],
  ["Monsoon Theory, live", "music", "hitec-city", "2026-11-14"],
  ["Sunday 5k around the lake", "sports", "secunderabad", "2026-11-01"],
  ["New jokes, small room", "comedy", "madhapur", "2026-10-24"],
  ["Ghazal night", "music", "khairatabad", "2026-10-17"],
  ["Short films from the Deccan", "film", "film-nagar", "2026-10-03"],
  ["The long table supper", "food", "lb-nagar", "2026-09-19"],
  ["Something with lanterns", "other", "other", "2026-09-05"],
  ["Rooftop vinyl", "nightlife", "gachibowli", "2026-08-22"],
  ["Kites and paper", "kids", "nanakramguda", "2026-08-08"],
];

/** Made-up evenings, newest first. The first one can be opened and has a host. */
export function passportFixture(count = EVENINGS.length): PassportStamp[] {
  return EVENINGS.slice(0, count).map(([title, category, area, day], i) => ({
    eventId: `ev-${i + 1}`,
    openId: i === 1 ? null : `ev-${i + 1}`,
    title,
    hostName: i === 0 ? "Lamp Room Club" : null,
    category,
    area,
    startsAt: `${day}T13:30:00.000Z`,
    timeKind: "timed",
  }));
}
