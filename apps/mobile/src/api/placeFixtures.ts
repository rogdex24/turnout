import type { Place, PlaceDetail } from "@turnout/contract/places";

/** Made-up places. The addresses answer nothing, so a story draws the art that stands in for a photo. */
export function placeFixture(overrides: Partial<Place> = {}): Place {
  return {
    slug: "seed-lake-path",
    url: "https://example.com/places/seed-lake-path",
    name: "Seed Lake Path",
    kind: "water",
    area: "gachibowli",
    lat: 17.4352,
    lng: 78.3676,
    line: "A made-up path beside a made-up lake.",
    photo: {
      url: "https://example.com/place-photos/seed-lake-path-0.jpg",
      width: 1280,
      height: 853,
      author: "Seed Photographer",
      licence: "CC BY-SA 4.0",
      licence_url: "https://creativecommons.org/licenses/by-sa/4.0/",
      source_url: "https://commons.wikimedia.org/wiki/File:Seed_lake_path.jpg",
    },
    ...overrides,
  };
}

const KINDS = [
  ["water", "gachibowli"],
  ["museum", "banjara-hills"],
  ["walk", "jubilee-hills"],
  ["heritage", "old-city"],
  ["arts", "madhapur"],
  ["market", "secunderabad"],
] as const;

/** Six, the fewest that Home has a row for. Each is about 2 km north of the one before. */
export const PLACES: Place[] = KINDS.map(([kind, area], index) =>
  placeFixture({ slug: `seed-place-${index + 1}`, name: `Seed Place ${index + 1}`, kind, area, lat: 17.4 + index * 0.02 }),
);

export function placeDetailFixture(overrides: Partial<PlaceDetail> = {}): PlaceDetail {
  return {
    ...placeFixture(),
    alone: "Walk the path once around and sit on a made-up bench.",
    heads_up: null,
    official_url: null,
    point_source: "wikidata",
    checked_at: "2026-10-01",
    nearby: [],
    ...overrides,
  };
}
