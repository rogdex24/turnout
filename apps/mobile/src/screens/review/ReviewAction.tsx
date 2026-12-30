import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ApiEvent } from "@turnout/contract/events";
import { springs } from "@turnout/design-tokens";
import { useRouter } from "expo-router";
import { Clock, Star } from "phosphor-react-native";
import { useEffect, useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { attendMutation, eventReviewsQuery } from "@/api/reviews";
import { passport } from "@/copy/passport";
import { review as copy } from "@/copy/review";
import { type ReviewAction as Action, reviewAction } from "@/model/reviewAction";
import { useApi } from "@/providers/hooks";
import { Section, useWash } from "@/screens/event/page";
import { EveningStamp } from "@/ui/EveningStamp";
import { FALL_MS } from "@/ui/fx/Stamp";
import { useTurned } from "@/ui/fx/useTurned";
import { LitBadge } from "@/ui/LitBadge";
import { LitCard } from "@/ui/LitCard";
import { moments } from "@/ui/moments";
import { FadeIn, Swap } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";

/** What the stamp of an event is made of. */
export type StampedEvent = Pick<ApiEvent, "id" | "category" | "starts_at_local"> & { venue: Pick<ApiEvent["venue"], "area"> };

export interface ReviewActionViewProps {
  action: Action;
  /** "I went" is being saved. */
  saving?: boolean;
  /** "I went" did not save. */
  failed?: boolean;
  onIWent: () => void;
  /** Left out where only "I went" is offered, on the review form. */
  onWrite?: () => void;
  /** The event page only, once they pressed "I went" on it: the stamp that comes down, and the way to the passport. */
  passport?: { event: StampedEvent; onOpen: () => void };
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

/** How far the card goes down under the stamp, in dp. */
const GIVE = 4;
/** The stamp waits this long, so the card has faded in and there is something to land on. */
const FALL_AFTER = 180;

/** `went`: the person said so a moment ago, so the card lights up and the stamp comes down on it. */
function ReviewSlot({
  action,
  saving = false,
  failed = false,
  onIWent,
  onWrite,
  passport,
  went,
}: ReviewActionViewProps & { went: boolean }) {
  const hit = useSharedValue(0);
  const give = useAnimatedStyle(() => ({ transform: [{ translateY: GIVE * hit.get() }, { scale: 1 - 0.015 * hit.get() }] }));
  const stamped =
    went && passport ? (
      <Stamped {...passport} onLand={() => hit.set(withSequence(withTiming(1, { duration: 50 }), withSpring(0, springs.snappy)))} />
    ) : null;
  if (action === "waitForEnd") {
    return (
      <Animated.View style={give}>
        <LitCard on className="gap-3 px-4 py-3">
          {stamped}
          <View className="flex-row items-center gap-3">
            <LitBadge icon={Clock} />
            <Text variant="body" accessibilityRole="summary" className="flex-1">
              {copy.action.waitForEnd}
            </Text>
          </View>
        </LitCard>
      </Animated.View>
    );
  }
  const iWent = action === "iWent";
  return (
    <Animated.View style={give} testID="review-action">
      <LitCard on={!iWent} className="gap-3 p-4">
        {stamped}
        <View className="flex-row items-center gap-3">
          <LitBadge icon={Star} />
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
    </Animated.View>
  );
}

/** The stamp of this evening coming down on the card. As it hits, the phone knocks, the card gives and the light goes out over the page. */
function Stamped({ event, onOpen, onLand }: { event: StampedEvent; onOpen: () => void; onLand: () => void }) {
  const still = useReducedMotion();
  const [landed, setLanded] = useState(false);
  useWash(landed);
  useEffect(() => AccessibilityInfo.announceForAccessibility(passport.fresh.stamped), []);
  return (
    // Over the words below it: the stamp starts out larger than its place.
    <View className="z-10 items-center border-line border-b pb-1 pt-3">
      <EveningStamp
        fresh
        lit
        delay={FALL_AFTER}
        eventId={event.id}
        category={event.category}
        area={event.venue.area}
        day={event.starts_at_local.slice(0, 10)}
        onLand={() => {
          moments.stamped();
          onLand();
          setLanded(true);
        }}
        testID="review-stamp"
      />
      {/* The words keep their place from the start and come up as the stamp hits. */}
      <FadeIn className="items-center" delay={still ? 0 : FALL_AFTER + FALL_MS} testID="review-stamp-words">
        <Text variant="body" className="mt-3 text-center">
          {passport.fresh.line}
        </Text>
        <TextButton title={passport.fresh.see} onPress={onOpen} testID="review-passport" />
      </FadeIn>
    </View>
  );
}

/**
 * The review slot on live data, for the event page: "I went", then a way to write or edit a review once the event ends. Owns the
 * reviews query (shared with the page's reviews section by key) and goes to the review form itself.
 */
export function ReviewAction({ event }: { event: StampedEvent }) {
  const eventId = event.id;
  const api = useApi();
  const queryClient = useQueryClient();
  const router = useRouter();
  const query = useQuery(eventReviewsQuery(api, eventId));
  const attend = useMutation(attendMutation(api, queryClient, eventId));
  return (
    <ReviewActionView
      // Drawn before the read is in, so what it offers fades in when it is.
      action={query.data ? reviewAction(query.data) : "none"}
      saving={attend.isPending}
      failed={attend.isError}
      onIWent={() => attend.mutate(undefined, { onError: () => moments.error() })}
      onWrite={() => router.push(`/event/${encodeURIComponent(eventId)}/review`)}
      // Only for a press on this page. The review form on top of it, another phone or a late read can also turn `attended` true, and then
      // nobody is looking here. Pending counts: the reviews take the server's yes a moment before the mutation is done.
      passport={attend.isPending || attend.isSuccess ? { event, onOpen: () => router.push("/passport") } : undefined}
    />
  );
}
