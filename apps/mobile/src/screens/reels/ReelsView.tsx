import { FlashList, type FlashListRef } from "@shopify/flash-list";
import type { Reel } from "@turnout/contract/app/reels";
import { setStatusBarStyle } from "expo-status-bar";
import { FilmSlate } from "phosphor-react-native";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { AppState, type NativeScrollEvent, type NativeSyntheticEvent, View } from "react-native";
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

/** How far from its place a page may still be, as a part of its height, to count as at rest. Offsets come rounded to the screen's pixels. */
const SETTLED_WITHIN = 0.02;
/**
 * How long a page stays in its place, with no scroll event, before it has settled. A fast swipe has events near the place of every page
 * it passes, and the two platforms end a swipe with different events, so only standing still tells.
 */
export const RESTED_MS = 150;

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
  // The reel that came to rest on screen. Views are counted for this one: a drag past half and back makes the next one active for a moment.
  const [settled, setSettled] = useState<Active>({ id: null, index: 0 });
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(resting.current), []);
  // The page under the scroll offset, to tell a data change that moved the active reel from a swipe.
  const shownIndex = useRef(0);
  const scroll = useSharedValue(0);
  // A reel stops when the app leaves the screen, as in other reel apps; iOS would otherwise keep it in the Dynamic Island.
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  // iOS says `inactive` for a pulled-down shade or a system question over the app: the reel stops, and the person has not left it.
  const [away, setAway] = useState(AppState.currentState === "background");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      setForeground(state === "active");
      setAway(state === "background");
    });
    return () => subscription.remove();
  }, []);
  const live = playing && foreground;

  const reels = list.status === "ready" ? list.reels : [];
  const indexOf = (at: Active) => {
    const found = at.id === null ? -1 : reels.findIndex((reel) => reel.id === at.id);
    return found === -1 ? Math.min(at.index, Math.max(reels.length - 1, 0)) : found;
  };
  const activeIndex = indexOf(active);
  // No id is the first reel before any swipe, or the page after the last reel: at rest there, no reel has settled.
  const settledIndex = settled.id === null ? settled.index : indexOf(settled);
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

  // The next reel takes over as soon as it covers half the screen, so it is already playing when the swipe settles.
  const onMove = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scroll.set(event.nativeEvent.contentOffset.y);
    const pages = event.nativeEvent.contentOffset.y / size.height;
    const index = Math.round(pages);
    shownIndex.current = index;
    const id = reels[index]?.id ?? null;
    const at = (was: Active) => (was.id === id && was.index === index ? was : { id, index });
    setActive(at);
    clearTimeout(resting.current);
    if (Math.abs(pages - index) < SETTLED_WITHIN) resting.current = setTimeout(() => setSettled(at), RESTED_MS);
  };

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
          onScroll={onMove}
          // iOS may leave out the last scroll event of a swipe, and this one says where the page came to rest.
          onMomentumScrollEnd={onMove}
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
              settledIndex={settledIndex}
              onTab={playing && !away}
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
