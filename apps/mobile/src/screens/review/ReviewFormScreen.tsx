import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { EventReviewsResponse, ReviewWriteRequest } from "@turnout/contract/app/reviews";
import { useState } from "react";
import { telemetry } from "@/analytics";
import { resumeReads } from "@/api/queryClient";
import { attendMutation, eventReviewsQuery, reviewWritten, writeReview } from "@/api/reviews";
import { isApiError, pendingRead } from "@/model/apiError";
import { reviewAction } from "@/model/reviewAction";
import { initialReviewForm, type ReviewForm, type ReviewProblem, reviewProblem, reviewRequest } from "@/model/reviewForm";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useHeldError } from "@/providers/useHeldError";
import { moments } from "@/ui/moments";
import { type ReviewBlock, type ReviewFormState, ReviewFormView } from "./ReviewFormView";

export interface ReviewFormScreenProps {
  eventId: string;
  onBack: () => void;
  onSeeEvents: () => void;
}

/** Why the form is not offered for this answer, or null when it is, or once they say they went. */
function blockFor(reviews: EventReviewsResponse): ReviewBlock | null {
  const action = reviewAction(reviews);
  if (action === "write" || action === "edit" || action === "iWent") return null;
  if (action === "waitForEnd") return "notEnded";
  return reviews.mine?.state === "removed" ? "removed" : "closed";
}

/** The review form on live data: asks who has not said they went to say so, reads the member's own review and the window, posts, then thanks them. */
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
      reviewWritten(queryClient, eventId, review);
      telemetry(prefs).track("review_posted", { event_id: eventId, rating: body.rating });
    },
    onError: (error) => {
      moments.error();
      const refused = isApiError(error) ? reviewProblem(error) : "failed";
      setProblem(refused);
      // What is cached was wrong about it, so read again whether they went: the form then offers "I went".
      if (refused === "notAttended") void query.refetch();
    },
  });
  const attend = useMutation(attendMutation(api, queryClient, eventId));
  const onIWent = () => {
    setProblem(null);
    attend.mutate(undefined, { onError: () => moments.error() });
  };

  const gone = isApiError(query.error) && query.error.kind === "not_found";
  const read = useHeldError(query.data ? { status: "ready" as const } : gone ? { status: "gone" as const } : pendingRead(query));

  const onRetry = () => {
    resumeReads();
    void query.refetch();
  };

  let state: ReviewFormState;
  if (post.isSuccess) state = { kind: "posted" };
  else if (query.data) {
    const block = blockFor(query.data);
    const form = draft ?? initialReviewForm(query.data.mine);
    if (block) state = { kind: "blocked", reason: block };
    else if (reviewAction(query.data) === "iWent") state = { kind: "iWent", saving: attend.isPending, failed: attend.isError, onIWent };
    else state = { kind: "form", form, editing: !!query.data.mine, saving: post.isPending, problem };
  } else if (gone) state = { kind: "gone" };
  else if (read.status === "error") state = { kind: "error", error: read.kind, retrying: "retrying" in read, onRetry };
  else state = { kind: "loading" };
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
