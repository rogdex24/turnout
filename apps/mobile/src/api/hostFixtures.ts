import type { OrganiserDetail } from "@turnout/contract/events";

/** A host as GET /api/organisers/:id sends it, for stories and tests. Made up. */
export function hostFixture(overrides: Partial<OrganiserDetail> = {}): OrganiserDetail {
  return {
    id: "org-1",
    slug: "boardroom-club",
    name: "Boardroom Club",
    url: "https://example.test/hosts/boardroom-club",
    instagram: "boardroomclub",
    website: "https://example.test",
    newcomer: {
      note: "Someone at the door pairs you with a table. Most people come alone the first time.",
      skill_level: "none_needed",
      what_to_bring: null,
      typical_size: "medium",
      languages: ["English", "Hindi"],
    },
    series: [{ id: "ser-1", repeats: "Every Saturday, 4 pm" }],
    rating: { count: 38, averageRating: 4.6, newcomerFriendly: { yes: 30, somewhat: 6, no: 2 } },
    ...overrides,
  };
}
