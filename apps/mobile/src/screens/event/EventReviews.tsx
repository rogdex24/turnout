import { useQuery } from "@tanstack/react-query";
import type { EventReviewsResponse, PublicReview } from "@turnout/contract/app/reviews";
import { colors } from "@turnout/design-tokens";
import { ChatsCircle, Star } from "phosphor-react-native";
import { Linking, View } from "react-native";
import { configQuery } from "@/api/config";
import { eventReviewsQuery } from "@/api/reviews";
import { review as copy } from "@/copy/review";
import { mailtoHref } from "@/model/grievance";
import { useApi } from "@/providers/hooks";
import { fade } from "@/ui/fx/light";
import { LitBadge } from "@/ui/LitBadge";
import { LitCard } from "@/ui/LitCard";
import { Swap } from "@/ui/motion";
import { Text } from "@/ui/primitives/Text";
import { RatingRollup } from "@/ui/RatingRollup";
import { ReviewCard } from "@/ui/ReviewCard";
import { Section } from "./page";

/** The event page shows this many reviews. */
export const REVIEWS_SHOWN = 3;

/**
 * The rollup and the newest reviews, labelled as members' words: the operator never reviews (guide.md, Rules). Every review but
 * the member's own carries Report when `onReport` is given.
 */
export function EventReviewsView({ reviews, onReport }: { reviews: EventReviewsResponse; onReport?: (review: PublicReview) => void }) {
  const mineId = reviews.mine?.id;
  const none = reviews.rollup.count === 0;
  return (
    <View className="gap-3" testID="event-reviews">
      <Section className="gap-3">
        <View className="flex-row items-center gap-3">
          <LitBadge icon={ChatsCircle} />
          <Text variant="title" className="flex-1" accessibilityRole="header">
            {copy.membersWords}
          </Text>
        </View>
        <LitCard on={false} className="gap-3 p-4">
          {none ? <EmptyStars /> : null}
          <RatingRollup rollup={reviews.rollup} />
        </LitCard>
      </Section>
      {reviews.reviews.slice(0, REVIEWS_SHOWN).map((item) => (
        <Section key={item.id}>
          <ReviewCard review={item} onReport={onReport && item.id !== mineId ? () => onReport(item) : undefined} />
        </Section>
      ))}
    </View>
  );
}

/** Five stars nobody has lit yet, over "No reviews yet". Decoration: the words say it. */
function EmptyStars() {
  return (
    <View className="flex-row gap-2" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[0.6, 0.5, 0.4, 0.32, 0.25].map((light) => (
        <Star key={light} size={26} color={fade(colors.dark.ink, light)} />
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
  return <Swap on={query.data !== undefined}>{query.data ? <EventReviewsView reviews={query.data} onReport={onReport} /> : null}</Swap>;
}
