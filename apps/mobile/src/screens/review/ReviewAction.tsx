import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Check, Clock, Star } from "phosphor-react-native";
import { View } from "react-native";
import { eventReviewsQuery, markAttended, updateCachedReviews } from "@/api/reviews";
import { review as copy } from "@/copy/review";
import { type ReviewAction as Action, reviewAction } from "@/model/reviewAction";
import { useApi } from "@/providers/hooks";
import { Section } from "@/screens/event/page";
import { useTurned } from "@/ui/fx/useTurned";
import { LitBadge } from "@/ui/LitBadge";
import { LitCard } from "@/ui/LitCard";
import { moments } from "@/ui/moments";
import { FadeIn, Swap } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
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
export function ReviewActionView(props: ReviewActionViewProps) {
  const went = useTurned(props.action, "iWent") && props.action !== "none";
  return (
    <Swap on={props.action}>
      {props.action === "none" ? null : (
        <Section>
          <ReviewSlot {...props} went={went} />
        </Section>
      )}
    </Swap>
  );
}

/** `went`: the person said so a moment ago, so the card lights up and a tick bursts out of it. */
function ReviewSlot({ action, saving = false, failed = false, onIWent, onWrite, went }: ReviewActionViewProps & { went: boolean }) {
  if (action === "waitForEnd") {
    return (
      <LitCard on className="flex-row items-center gap-3 px-4 py-3">
        <LitBadge icon={went ? Check : Clock} fresh={went} />
        <Text variant="body" accessibilityRole="summary" className="flex-1">
          {copy.action.waitForEnd}
        </Text>
      </LitCard>
    );
  }
  const iWent = action === "iWent";
  return (
    <View testID="review-action">
      <LitCard on={!iWent} className="gap-3 p-4">
        <View className="flex-row items-center gap-3">
          <LitBadge icon={went ? Check : Star} fresh={went} />
          <Text variant="title" className="flex-1">
            {iWent ? copy.action.didYouGo : copy.action.prompt}
          </Text>
        </View>
        {iWent ? (
          <Button variant="secondary" title={copy.action.iWent} loading={saving} onPress={onIWent} />
        ) : (
          <Button title={action === "edit" ? copy.action.edit : copy.action.write} sheen={action === "write"} onPress={onWrite} />
        )}
        {failed ? (
          <FadeIn>
            <Text variant="meta" className="text-muted" accessibilityLiveRegion="polite">
              {copy.action.iWentFailed}
            </Text>
          </FadeIn>
        ) : null}
      </LitCard>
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
  return (
    <ReviewActionView
      // Drawn before the read is in, so what it offers fades in when it is.
      action={query.data ? reviewAction(query.data) : "none"}
      saving={attend.isPending}
      failed={attend.isError}
      onIWent={() => attend.mutate()}
      onWrite={() => router.push(`/event/${encodeURIComponent(eventId)}/review`)}
    />
  );
}
