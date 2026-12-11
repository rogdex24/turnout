import { useQuery } from "@tanstack/react-query";
import type { EventReviewsResponse } from "@turnout/contract/app/reviews";
import { View } from "react-native";
import { eventReviewsQuery } from "@/api/reviews";
import { review as copy } from "@/copy/review";
import { useApi } from "@/providers/hooks";
import { Text } from "@/ui/primitives/Text";
import { RatingRollup } from "@/ui/RatingRollup";
import { ReviewCard } from "@/ui/ReviewCard";

/** The event page shows this many reviews. */
export const REVIEWS_SHOWN = 3;

/** The rollup and the newest reviews, labelled as members' words: the operator never reviews (guide.md, Rules). */
export function EventReviewsView({ reviews }: { reviews: EventReviewsResponse }) {
  return (
    <View className="gap-3" testID="event-reviews">
      <Text variant="title" accessibilityRole="header">
        {copy.membersWords}
      </Text>
      <RatingRollup rollup={reviews.rollup} />
      {reviews.reviews.slice(0, REVIEWS_SHOWN).map((item) => (
        <ReviewCard key={item.id} review={item} />
      ))}
    </View>
  );
}

/** The reviews section on live data. It shares the reviews query with `ReviewAction`; while loading or after a failure it is not drawn. */
export function EventReviews({ eventId }: { eventId: string }) {
  const api = useApi();
  const query = useQuery(eventReviewsQuery(api, eventId));
  return query.data ? <EventReviewsView reviews={query.data} /> : null;
}
