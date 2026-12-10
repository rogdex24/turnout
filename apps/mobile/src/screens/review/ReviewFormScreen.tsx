import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EventReviewsResponse, ReviewWriteRequest } from "@turnout/contract/app/reviews";
import { useState } from "react";
import { telemetry } from "@/analytics";
import { eventReviewsQuery, updateCachedReviews, writeReview } from "@/api/reviews";
import { isApiError, pendingRead } from "@/model/apiError";
import { reviewAction } from "@/model/reviewAction";
import { initialReviewForm, type ReviewForm, type ReviewProblem, reviewProblem, reviewRequest } from "@/model/reviewForm";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { moments } from "@/ui/moments";
import { type ReviewBlock, type ReviewFormState, ReviewFormView } from "./ReviewFormView";

export interface ReviewFormScreenProps {
  eventId: string;
  onBack: () => void;
  onSeeEvents: () => void;
}

/** Why the form is not offered for this answer, or null when it is. */
function blockFor(reviews: EventReviewsResponse): ReviewBlock | null {
  const action = reviewAction(reviews);
  if (action === "write" || action === "edit") return null;
  if (action === "iWent") return "notAttended";
  if (action === "waitForEnd") return "notEnded";
  return reviews.mine?.state === "removed" ? "removed" : "closed";
}

/** The review form on live data: reads the member's own review and the window, posts, then thanks them. */
export function ReviewFormScreen({ eventId, onBack, onSeeEvents }: ReviewFormScreenProps) {
  const api = useApi();
  const { prefs } = useDeps();
  const queryClient = useQueryClient();
  const query = useQuery(eventReviewsQuery(api, eventId));
  // The member's edits; null until they change something, so the form starts from their saved review once it loads.
  const [draft, setDraft] = useState<ReviewForm | null>(null);
  const [problem, setProblem] = useState<ReviewProblem | "missing" | null>(null);
  const post = useMutation({
    mutationFn: (body: ReviewWriteRequest) => writeReview(api, eventId, body),
    onSuccess: ({ review }, body) => {
      updateCachedReviews(queryClient, eventId, (reviews) => ({ ...reviews, mine: review }));
      telemetry(prefs).track("review_posted", { event_id: eventId, rating: body.rating });
    },
    onError: (error) => {
      moments.error();
      setProblem(isApiError(error) ? reviewProblem(error) : "failed");
    },
  });

  let state: ReviewFormState;
  if (post.isSuccess) state = { kind: "posted" };
  else if (query.data) {
    const block = blockFor(query.data);
    const form = draft ?? initialReviewForm(query.data.mine);
    state = block
      ? { kind: "blocked", reason: block }
      : { kind: "form", form, editing: !!query.data.mine, saving: post.isPending, problem };
  } else if (isApiError(query.error) && query.error.kind === "not_found") state = { kind: "gone" };
  else {
    const read = pendingRead(query);
    state = read.status === "loading" ? { kind: "loading" } : { kind: "error", error: read.kind, onRetry: () => void query.refetch() };
  }
  if (problem === "gone") state = { kind: "gone" };

  return (
    <ReviewFormView
      state={state}
      onChange={(form) => {
        setDraft(form);
        setProblem(null);
      }}
      onSubmit={() => {
        const body = reviewRequest(draft ?? initialReviewForm(query.data?.mine));
        if (body === null) {
          moments.error();
          setProblem("missing");
          return;
        }
        post.mutate(body);
      }}
      onBack={onBack}
      onSeeEvents={onSeeEvents}
    />
  );
}
