import type { ReviewRollup } from "@turnout/contract/app/reviews";
import { Star } from "phosphor-react-native";
import { View } from "react-native";
import { review as copy } from "@/copy/review";
import { Icon } from "./primitives/Icon";
import { Text } from "./primitives/Text";
import { displayFaceStyle } from "./textScale";

/** One decimal, the way the site shows it: 4.6. */
export const formatRating = (average: number) => average.toFixed(1);

/**
 * The reviews summed up for an event or a host: the average, how many went, and how many found it newcomer-friendly. Read as one
 * sentence by a screen reader. With no reviews it says so plainly.
 */
export function RatingRollup({ rollup }: { rollup: ReviewRollup }) {
  if (rollup.count === 0 || rollup.averageRating === null) {
    return (
      <View accessible accessibilityLabel={`${copy.rollup.none}. ${copy.rollup.noneBody}`} testID="rating-rollup">
        <Text variant="title">{copy.rollup.none}</Text>
        <Text variant="meta" className="text-muted">
          {copy.rollup.noneBody}
        </Text>
      </View>
    );
  }
  const rating = formatRating(rollup.averageRating);
  const from = copy.rollup.from(rollup.count);
  const share = copy.rollup.newcomerShare(rollup.newcomerFriendly.yes, rollup.count);
  return (
    <View
      accessible
      accessibilityLabel={`${copy.rollup.average(rating)}, ${from}. ${share}.`}
      className="flex-row items-center gap-3"
      testID="rating-rollup"
    >
      <View className="flex-row items-center gap-1">
        <Icon icon={Star} tone="ink" weight="fill" />
        <Text
          variant="body"
          tabular
          allowFontScaling={false}
          className="font-display font-extrabold"
          style={displayFaceStyle("display-numeral", 32)}
        >
          {rating}
        </Text>
      </View>
      <View className="min-w-0 flex-1">
        <Text variant="control">{from}</Text>
        <Text variant="meta" className="text-muted">
          {share}
        </Text>
      </View>
    </View>
  );
}
