import type { MyReview, NewcomerFriendly, ReviewWriteRequest } from "@turnout/contract/app/reviews";
import { REVIEW_BODY_MAX } from "@turnout/contract/app/reviews";
import type { ApiError } from "./apiError";

/** The review form while it is being filled in. A null answer is one not given yet. */
export interface ReviewForm {
  rating: number | null;
  newcomerFriendly: NewcomerFriendly | null;
  wasWelcomed: boolean | null;
  wouldReturn: boolean | null;
  body: string;
}

/** Empty for a first review, the member's answers for an edit. */
export function initialReviewForm(mine: MyReview | null | undefined): ReviewForm {
  if (!mine) return { rating: null, newcomerFriendly: null, wasWelcomed: null, wouldReturn: null, body: "" };
  const { rating, newcomerFriendly, wasWelcomed, wouldReturn, body } = mine;
  return { rating, newcomerFriendly, wasWelcomed, wouldReturn, body: body ?? "" };
}

/** The request to send, or null while a required answer is missing. The text is optional and capped as the server caps it. */
export function reviewRequest(form: ReviewForm): ReviewWriteRequest | null {
  const { rating, newcomerFriendly, wasWelcomed, wouldReturn } = form;
  if (rating === null || newcomerFriendly === null || wasWelcomed === null || wouldReturn === null) return null;
  const body = form.body.trim().slice(0, REVIEW_BODY_MAX);
  return { rating, newcomerFriendly, wasWelcomed, wouldReturn, body: body === "" ? null : body };
}

/** Why a post was refused, in the form's words. */
export type ReviewProblem = "notAttended" | "closed" | "gone" | "failed";

/**
 * Reads the server's answer: 403 asks them to say they went first, 409 means reviews are closed, 404 that the event is gone. The
 * form is only offered inside the window and never for a removed review, so those are the cases left by the time a post fails.
 */
export function reviewProblem(error: ApiError): ReviewProblem {
  if (error.kind === "not_found") return "gone";
  if (error.kind === "forbidden") return "notAttended";
  if (error.status === 409) return "closed";
  return "failed";
}
