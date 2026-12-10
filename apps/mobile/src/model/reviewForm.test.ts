import { REVIEW_BODY_MAX } from "@turnout/contract/app/reviews";
import { myReviewFixture } from "@/api/reviewFixtures";
import { ApiError } from "./apiError";
import { initialReviewForm, reviewProblem, reviewRequest } from "./reviewForm";

const complete = { rating: 4, newcomerFriendly: "yes", wasWelcomed: true, wouldReturn: false, body: "" } as const;

it("starts empty, or from the member's own review for an edit", () => {
  expect(initialReviewForm(null)).toEqual({ rating: null, newcomerFriendly: null, wasWelcomed: null, wouldReturn: null, body: "" });
  expect(initialReviewForm(myReviewFixture({ body: null }))).toEqual({
    rating: 4,
    newcomerFriendly: "somewhat",
    wasWelcomed: true,
    wouldReturn: true,
    body: "",
  });
});

it("sends nothing until the rating and the three answers are in", () => {
  expect(reviewRequest({ ...complete, rating: null })).toBeNull();
  expect(reviewRequest({ ...complete, wouldReturn: null })).toBeNull();
  expect(reviewRequest(complete)).toEqual({ ...complete, body: null });
});

it("trims the text and caps it at the server's length", () => {
  expect(reviewRequest({ ...complete, body: "  Good night  " })?.body).toBe("Good night");
  expect(reviewRequest({ ...complete, body: "x".repeat(REVIEW_BODY_MAX + 5) })?.body).toHaveLength(REVIEW_BODY_MAX);
});

it("reads each refusal", () => {
  expect(reviewProblem(new ApiError("forbidden", 403, "forbidden"))).toBe("notAttended");
  expect(reviewProblem(new ApiError("validation", 409, "outside_window"))).toBe("closed");
  expect(reviewProblem(new ApiError("not_found", 404, "not_found"))).toBe("gone");
  expect(reviewProblem(new ApiError("offline", null, null))).toBe("failed");
});
