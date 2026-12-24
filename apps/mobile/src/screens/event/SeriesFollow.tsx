import { Check, Plus } from "phosphor-react-native";
import { isFollowing, useFollow, useFollows } from "@/api/activity";
import { event as copy } from "@/copy/event";
import { LitToggle } from "@/ui/LitToggle";
import { moments } from "@/ui/moments";
import { TextButton } from "@/ui/primitives/TextButton";

export interface SeriesFollowProps {
  seriesId: string;
  /** Shown in Saved until the server answers with the series' own title. */
  name: string;
}

/** "Follow this series" under the repeats line. A follower gets a notice when a new date of the series is listed. */
export function SeriesFollow({ seriesId, name }: SeriesFollowProps) {
  const follows = useFollows();
  const follow = useFollow();
  const following = isFollowing(follows.data, "series", seriesId);
  return (
    <LitToggle on={following} className="self-start rounded-pill border border-outline">
      <TextButton
        title={following ? copy.followingSeries : copy.followSeries}
        icon={following ? Check : Plus}
        on={following}
        accessibilityLabel={following ? copy.followingSeriesLabel : copy.followSeriesLabel}
        accessibilityState={{ selected: following }}
        className="px-4"
        onPress={() => {
          moments.selection();
          follow.mutate(
            { follow: { kind: "series", id: seriesId, name, followedAt: new Date().toISOString() }, followed: !following },
            { onError: () => moments.error() },
          );
        }}
        testID="event-series-follow"
      />
    </LitToggle>
  );
}
