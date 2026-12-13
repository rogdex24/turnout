import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Clock } from "phosphor-react-native";
import { View } from "react-native";
import { eventReviewsQuery, markAttended, updateCachedReviews } from "@/api/reviews";
import { review as copy } from "@/copy/review";
import { type ReviewAction as Action, reviewAction } from "@/model/reviewAction";
import { useApi } from "@/providers/hooks";
import { moments } from "@/ui/moments";
import { Button } from "@/ui/primitives/Button";
import { Note } from "@/ui/primitives/Note";
import { Text } from "@/ui/primitives/Text";

export interface ReviewActionViewProps {
  action: Action;
  /** "I went" is being saved. */
  saving?: boolean;
  /** "I went" did not save. */
  failed?: boolean;
  onIWent: () => void;
  onWrite: () => void;
}

/** The event page's review slot, by state. Nothing at all when there is nothing to offer. */
export function ReviewActionView({ action, saving = false, failed = false, onIWent, onWrite }: ReviewActionViewProps) {
  if (action === "none") return null;
  if (action === "waitForEnd") return <Note icon={Clock}>{copy.action.waitForEnd}</Note>;
  const iWent = action === "iWent";
  return (
    <View className="gap-3 rounded-card border border-line bg-surface p-4" testID="review-action">
      <Text variant="title">{iWent ? copy.action.didYouGo : copy.action.prompt}</Text>
      {iWent ? (
        <Button variant="secondary" title={copy.action.iWent} loading={saving} onPress={onIWent} />
      ) : (
        <Button title={action === "edit" ? copy.action.edit : copy.action.write} onPress={onWrite} />
      )}
      {failed ? (
        <Text variant="meta" className="text-muted" accessibilityLiveRegion="polite">
          {copy.action.iWentFailed}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * The review slot on live data, for the event page: "I went", then a way to write or edit a review once the event ends. Owns the
 * reviews query (shared with the page's reviews section by key) and goes to the review form itself.
 */
export function ReviewAction({ eventId }: { eventId: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const router = useRouter();
  const query = useQuery(eventReviewsQuery(api, eventId));
  const attend = useMutation({
    mutationFn: () => markAttended(api, eventId),
    onSuccess: () => updateCachedReviews(queryClient, eventId, (reviews) => ({ ...reviews, attended: true })),
    onError: () => moments.error(),
  });
  if (!query.data) return null;
  return (
    <ReviewActionView
      action={reviewAction(query.data)}
      saving={attend.isPending}
      failed={attend.isError}
      onIWent={() => attend.mutate()}
      onWrite={() => router.push(`/event/${encodeURIComponent(eventId)}/review`)}
    />
  );
}
