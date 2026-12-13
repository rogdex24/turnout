import { useQuery } from "@tanstack/react-query";
import type { EventReviewsResponse, PublicReview } from "@turnout/contract/app/reviews";
import { Linking, View } from "react-native";
import { configQuery } from "@/api/config";
import { eventReviewsQuery } from "@/api/reviews";
import { review as copy } from "@/copy/review";
import { mailtoHref } from "@/model/grievance";
import { useApi } from "@/providers/hooks";
import { Text } from "@/ui/primitives/Text";
import { RatingRollup } from "@/ui/RatingRollup";
import { ReviewCard } from "@/ui/ReviewCard";

/** The event page shows this many reviews. */
export const REVIEWS_SHOWN = 3;

/**
 * The rollup and the newest reviews, labelled as members' words: the operator never reviews (guide.md, Rules). Every review but
 * the member's own carries Report when `onReport` is given.
 */
export function EventReviewsView({ reviews, onReport }: { reviews: EventReviewsResponse; onReport?: (review: PublicReview) => void }) {
  const mineId = reviews.mine?.id;
  return (
    <View className="gap-3" testID="event-reviews">
      <Text variant="title" accessibilityRole="header">
        {copy.membersWords}
      </Text>
      <RatingRollup rollup={reviews.rollup} />
      {reviews.reviews.slice(0, REVIEWS_SHOWN).map((item) => (
        <ReviewCard key={item.id} review={item} onReport={onReport && item.id !== mineId ? () => onReport(item) : undefined} />
      ))}
    </View>
  );
}

/**
 * The reviews section on live data. It shares the reviews query with `ReviewAction`; while loading or after a failure it is not drawn.
 * Report opens an email to the grievance officer from `GET /config`, the way the terms describe; until the config loads there is
 * no Report.
 */
export function EventReviews({ eventId, eventTitle }: { eventId: string; eventTitle?: string }) {
  const api = useApi();
  const query = useQuery(eventReviewsQuery(api, eventId));
  const email = useQuery(configQuery(api)).data?.grievance.email;
  const onReport = email
    ? (item: PublicReview) =>
        void Linking.openURL(mailtoHref(email, copy.card.reportSubject(item.id, eventId, eventTitle))).catch(() => undefined)
    : undefined;
  return query.data ? <EventReviewsView reviews={query.data} onReport={onReport} /> : null;
}
