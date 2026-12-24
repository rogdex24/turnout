import { eventReviewsFixture, myReviewFixture } from "@/model/reviewFixtures";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";
import { attendMutation, reviewWritten } from "./reviews";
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

it('keeps "I went" when a read that began before it answers after it', async () => {
  const queryClient = testQueryClient();
  const queryKey = queryKeys.reviews("ev-1");
  const before = eventReviewsFixture({ attended: false, reviewWindow: "open" });
  queryClient.setQueryData(queryKey, before);
  let answer: (reviews: typeof before) => void = () => undefined;
  const reading = queryClient
    .fetchQuery({ queryKey, queryFn: () => new Promise<typeof before>((resolve) => (answer = resolve)), staleTime: 0 })
    .catch(() => undefined);
  await attendMutation({} as ApiClient, queryClient, "ev-1").onSuccess();
  answer(before);
  await reading;
  expect(queryClient.getQueryData(queryKey)).toMatchObject({ attended: true });
});
