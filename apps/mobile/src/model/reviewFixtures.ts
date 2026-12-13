import type { EventReviewsResponse, MyReview, PublicReview } from "@turnout/contract/app/reviews";

/** Reviews as the server sends them, for stories and tests. Names are made up. */
export function publicReviewFixture(overrides: Partial<PublicReview> = {}): PublicReview {
  return {
    id: "rv-1",
    firstName: "Meera",
    rating: 5,
    newcomerFriendly: "yes",
    wasWelcomed: true,
    wouldReturn: true,
    body: "I knew nobody. The host paired me up in the first five minutes and I stayed for dinner after.",
    createdAt: "2026-11-30T12:00:00.000Z",
    hostReply: null,
    hostRepliedAt: null,
    ...overrides,
  };
}

export function myReviewFixture(overrides: Partial<MyReview> = {}): MyReview {
  return {
    id: "rv-mine",
    rating: 4,
    newcomerFriendly: "somewhat",
    wasWelcomed: true,
    wouldReturn: true,
    body: "Friendly crowd, a little loud.",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    hostReply: null,
    hostRepliedAt: null,
    state: "visible",
    ...overrides,
  };
}

export function eventReviewsFixture(overrides: Partial<EventReviewsResponse> = {}): EventReviewsResponse {
  return {
    rollup: { count: 38, averageRating: 4.6, newcomerFriendly: { yes: 30, somewhat: 6, no: 2 } },
    reviews: [
      publicReviewFixture(),
      publicReviewFixture({
        id: "rv-2",
        firstName: "Arjun",
        rating: 4,
        newcomerFriendly: "somewhat",
        body: "Good games, but most people came in pairs.",
        hostReply: "Thanks Arjun. We now seat solo players together at the first table.",
        hostRepliedAt: "2026-12-01T09:00:00.000Z",
      }),
      publicReviewFixture({ id: "rv-3", firstName: null, rating: 5, body: null, wasWelcomed: false }),
    ],
    next: null,
    attended: false,
    mine: null,
    reviewWindow: "open",
    ...overrides,
  };
}
