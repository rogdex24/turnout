import { eventReviewsFixture, myReviewFixture } from "@/model/reviewFixtures";
import { queryKeys } from "./keys";
import { reviewWritten } from "./reviews";
import { clearTestClients, testQueryClient } from "./testing";

afterEach(clearTestClients);

it("keeps the new review and marks the event's reviews and every host page stale after a write", () => {
  const queryClient = testQueryClient();
  queryClient.setQueryData(queryKeys.reviews("ev-1"), eventReviewsFixture({ attended: true, reviewWindow: "open" }));
  queryClient.setQueryData(queryKeys.reviews("ev-2"), eventReviewsFixture());
  queryClient.setQueryData(queryKeys.organiser("o1"), { id: "o1" });
  const review = myReviewFixture({ rating: 5 });

  reviewWritten(queryClient, "ev-1", review);

  expect(queryClient.getQueryData(queryKeys.reviews("ev-1"))).toMatchObject({ mine: review });
  expect(queryClient.getQueryState(queryKeys.reviews("ev-1"))?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(queryKeys.organiser("o1"))?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(queryKeys.reviews("ev-2"))?.isInvalidated).toBe(false);
});
