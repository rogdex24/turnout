import type { PublicReview } from "@turnout/contract/app/reviews";
import { ChatCircle, Star } from "phosphor-react-native";
import { View } from "react-native";
import { review as copy } from "@/copy/review";
import { Icon } from "./primitives/Icon";
import { Text } from "./primitives/Text";
import { TextButton } from "./primitives/TextButton";

const STARS = [1, 2, 3, 4, 5] as const;

/** The answers to the yes-or-no questions, as short facts. Only what helps the next newcomer. */
function facts(item: PublicReview): string[] {
  return [
    copy.card.newcomer[item.newcomerFriendly],
    ...(item.wasWelcomed ? [copy.card.welcomed] : []),
    ...(item.wouldReturn ? [copy.card.wouldReturn] : []),
  ];
}

/**
 * One member's review: their first name, the stars, the facts and their words, with the host's one reply under it. A member's words,
 * never the operator's, and the page that lists them says so. `onReport` adds the Report action; the screen leaves it off the
 * member's own review.
 */
export function ReviewCard({ review: item, onReport }: { review: PublicReview; onReport?: () => void }) {
  const name = item.firstName ?? copy.card.anonymous;
  const stars = copy.card.stars(item.rating);
  const list = facts(item);
  return (
    <View className="gap-2 rounded-card border border-line bg-surface p-4" testID="review-card">
      <View accessible accessibilityLabel={`${name}, ${stars}. ${list.join(". ")}.`} className="gap-1">
        <View className="flex-row items-center justify-between gap-3">
          <Text variant="control" className="min-w-0 shrink font-semibold" numberOfLines={1}>
            {name}
          </Text>
          <View className="flex-row gap-0.5">
            {STARS.map((n) => (
              <Icon
                key={n}
                icon={Star}
                size="sm"
                tone={n <= item.rating ? "ink" : "muted"}
                weight={n <= item.rating ? "fill" : "regular"}
              />
            ))}
          </View>
        </View>
        <Text variant="meta" className="text-muted">
          {list.join(" · ")}
        </Text>
      </View>
      {item.body ? <Text variant="body">{item.body}</Text> : null}
      {item.hostReply ? (
        <View className="flex-row gap-2 rounded-field bg-surface-raised px-3 py-2">
          <Icon icon={ChatCircle} size="sm" tone="muted" />
          <View className="min-w-0 flex-1">
            <Text variant="label" className="text-muted">
              {copy.card.hostReply}
            </Text>
            <Text variant="body">{item.hostReply}</Text>
          </View>
        </View>
      ) : null}
      {onReport ? (
        <TextButton
          title={copy.card.report}
          accessibilityLabel={copy.card.reportLabel(name)}
          link
          className="self-end px-0"
          onPress={onReport}
          testID="review-report"
        />
      ) : null}
    </View>
  );
}
