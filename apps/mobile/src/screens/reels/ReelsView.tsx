import { FlashList, type FlashListRef } from "@shopify/flash-list";
import type { Reel } from "@turnout/contract/app/reels";
import { setStatusBarStyle } from "expo-status-bar";
import { FilmSlate } from "phosphor-react-native";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { AppState, View } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { reels as copy } from "@/copy/reels";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { DotsToTick } from "@/ui/fx/DotsToTick";
import { Waiting } from "@/ui/motion";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { useColors } from "@/ui/theme";
import { type EventPageProps, ReelPage } from "./ReelPage";
import { ReelWait } from "./ReelWait";

export type ReelsList =
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean }
  | { status: "ready"; reels: Reel[] };

export interface ReelsViewProps {
  list: ReelsList;
  /** The next page: loading, or it failed and waits for Try again. */
  more: "idle" | "loading" | "failed";
  onEndReached: () => void;
  onRetry: () => void;
  onRetryMore: () => void;
  onToggleSave: (reel: Reel) => void;
  EventPage: ComponentType<EventPageProps>;
  /** False while another tab or screen is in front. */
  playing: boolean;
}

/** How long the reel on screen plays before the next one's video is buffered (DESIGN.md, Reels). */
export const PRIME_AFTER_MS = 3000;

/** The reel on screen, by id, so reels added or expired ahead of it do not swap it; the index is where it was last seen. */
interface Active {
  id: string | null;
  index: number;
}

/**
 * The Reels tab: one reel per screen, swiped up to the next. Only the reel that covers most of the screen plays; the next one is
 * loaded, and buffered once the one on screen has played a while, so a swipe starts at once. Nothing is loaded while the tab is
 * behind another or the app is in the background. The page is dark in both themes, a stage for the video.
 */
export function ReelsView({ list, more, onEndReached, onRetry, onRetryMore, onToggleSave, EventPage, playing }: ReelsViewProps) {
  const colors = useColors();
  const listRef = useRef<FlashListRef<Reel>>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [active, setActive] = useState<Active>({ id: null, index: 0 });
  // The page under the scroll offset, to tell a data change that moved the active reel from a swipe.
  const shownIndex = useRef(0);
  const scroll = useSharedValue(0);
  // A reel stops when the app leaves the screen, as in other reel apps; iOS would otherwise keep it in the Dynamic Island.
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setForeground(state === "active"));
    return () => subscription.remove();
  }, []);
  const live = playing && foreground;

  const reels = list.status === "ready" ? list.reels : [];
  const found = active.id === null ? -1 : reels.findIndex((reel) => reel.id === active.id);
  const activeIndex = found === -1 ? Math.min(active.index, Math.max(reels.length - 1, 0)) : found;
  const activeId = reels[activeIndex]?.id ?? null;

  // Reels added or expired ahead moved the active reel to another index: keep it on screen.
  useEffect(() => {
    if (size.height === 0 || activeIndex === shownIndex.current) return;
    shownIndex.current = activeIndex;
    listRef.current?.scrollToOffset({ offset: activeIndex * size.height, animated: false });
  }, [activeIndex, size.height]);

  // The next reel buffers only after the one on screen has played a while, so a quick flick through does not download every video.
  // shortcut: the same delay on Wi-Fi and on mobile data; read expo-network's type to prime at once on Wi-Fi if swipes feel slow there.
  const [primedAfter, setPrimedAfter] = useState<string | null>(null);
  useEffect(() => {
    if (!live || activeId === null) return;
    const timer = setTimeout(() => setPrimedAfter(activeId), PRIME_AFTER_MS);
    return () => clearTimeout(timer);
  }, [live, activeId]);

  // The reels sit on a dark stage, so the status icons are light there; the other states are drawn on the theme's background.
  const onStage = reels.length > 0;
  useEffect(() => {
    if (playing) setStatusBarStyle(onStage ? "light" : "auto");
  }, [playing, onStage]);

  if (list.status !== "ready" || list.reels.length === 0) {
    return (
      <SafeAreaView className="flex-1 bg-bg" edges={["top"]} testID="reels">
        {list.status === "loading" ? (
          <View className="absolute inset-0" accessible accessibilityLabel={copy.loading}>
            <Waiting className="flex-1">
              <ReelWait live={playing} />
            </Waiting>
          </View>
        ) : list.status === "error" ? (
          <ErrorState kind={list.kind} retrying={list.retrying} onRetry={onRetry} />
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
          ref={listRef}
          testID="reels-list"
          data={list.reels}
          keyExtractor={(reel) => reel.id}
          // Every row is a reel page; the loading or retry page at the end is the footer, not a row.
          getItemType={() => "reel"}
          // The pages fill the screen under the bars and inset themselves, so the list must not shift its paging by the bars.
          contentInsetAdjustmentBehavior="never"
          pagingEnabled
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          // The list's own keeping of a row would move the page under the finger; the active reel is kept by id above instead.
          maintainVisibleContentPosition={{ disabled: true }}
          // The next reel takes over as soon as it covers half the screen, so it is already playing when the swipe settles.
          onScroll={(event) => {
            scroll.set(event.nativeEvent.contentOffset.y);
            const index = Math.round(event.nativeEvent.contentOffset.y / size.height);
            shownIndex.current = index;
            const id = list.reels[index]?.id ?? null;
            setActive((was) => (was.id === id && was.index === index ? was : { id, index }));
          }}
          scrollEventThrottle={16}
          onEndReached={onEndReached}
          onEndReachedThreshold={2}
          renderItem={({ item, index }) => (
            <ReelPage
              reel={item}
              index={index}
              scroll={scroll}
              width={size.width}
              height={size.height}
              active={live && index === activeIndex}
              near={live && (index === activeIndex || index === activeIndex + 1)}
              prime={index === activeIndex + 1 && primedAfter === activeId}
              onToggleSave={onToggleSave}
              EventPage={EventPage}
            />
          )}
          // One more page at the end while the next reels load, or with Try again when they would not.
          ListFooterComponent={
            more === "idle" ? null : (
              <View
                style={{ width: size.width, height: size.height }}
                className="items-center justify-center gap-2 bg-marquee px-8"
                testID="reels-more"
              >
                {more === "loading" ? (
                  <View accessible accessibilityLabel={copy.more.loading}>
                    <DotsToTick color={colors.onPhoto} />
                  </View>
                ) : (
                  <>
                    <Text variant="body" className="text-center text-on-photo">
                      {copy.more.failed}
                    </Text>
                    <TextButton title={copy.more.retry} onPhoto onPress={onRetryMore} />
                  </>
                )}
              </View>
            )
          }
        />
      ) : null}
    </View>
  );
}
