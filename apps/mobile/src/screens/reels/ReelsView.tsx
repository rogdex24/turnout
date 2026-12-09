import { FlashList } from "@shopify/flash-list";
import type { Reel } from "@turnout/contract/app/reels";
import { FilmSlate } from "phosphor-react-native";
import { type ComponentType, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { reels as copy } from "@/copy/reels";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { useColors } from "@/ui/theme";
import { ReelPage, type ShowPageProps } from "./ReelPage";

export type ReelsList =
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]> }
  | { status: "ready"; reels: Reel[] };

export interface ReelsViewProps {
  list: ReelsList;
  onEndReached: () => void;
  onRetry: () => void;
  onToggleSave: (reel: Reel) => void;
  ShowPage: ComponentType<ShowPageProps>;
}

/**
 * The Reels tab: one reel per screen, swiped up to the next. Only the reel on screen plays; the reels next to it are loaded so a
 * swipe starts at once, and the rest load nothing. The page is dark in both themes, a stage for the video.
 */
export function ReelsView({ list, onEndReached, onRetry, onToggleSave, ShowPage }: ReelsViewProps) {
  const colors = useColors();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [active, setActive] = useState(0);

  if (list.status !== "ready" || list.reels.length === 0) {
    return (
      <SafeAreaView className="flex-1 bg-bg" edges={["top"]} testID="reels">
        {list.status === "loading" ? (
          <View className="flex-1 items-center justify-center" accessible accessibilityLabel={copy.loading}>
            <ActivityIndicator color={colors.ink} />
          </View>
        ) : list.status === "error" ? (
          <ErrorState kind={list.kind} onRetry={onRetry} />
        ) : (
          <EmptyState icon={FilmSlate} title={copy.empty.title} body={copy.empty.body} />
        )}
      </SafeAreaView>
    );
  }

  return (
    <View
      className="flex-1 bg-marquee"
      onLayout={(event) => setSize({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
      testID="reels"
    >
      {size.height > 0 ? (
        <FlashList<Reel>
          data={list.reels}
          keyExtractor={(reel) => reel.id}
          // The pages fill the screen under the bars and inset themselves, so the list must not shift its paging by the bars.
          contentInsetAdjustmentBehavior="never"
          pagingEnabled
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          // The feed only grows at the bottom; keeping a row in place on a data change would move the page under the finger.
          maintainVisibleContentPosition={{ disabled: true }}
          onMomentumScrollEnd={(event) => setActive(Math.round(event.nativeEvent.contentOffset.y / size.height))}
          onEndReached={onEndReached}
          onEndReachedThreshold={2}
          renderItem={({ item, index }) => (
            <ReelPage
              reel={item}
              width={size.width}
              height={size.height}
              active={index === active}
              near={Math.abs(index - active) <= 1}
              onToggleSave={onToggleSave}
              ShowPage={ShowPage}
            />
          )}
        />
      ) : null}
    </View>
  );
}
