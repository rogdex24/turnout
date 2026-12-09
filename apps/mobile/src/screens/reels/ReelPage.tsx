import type { Reel } from "@turnout/contract/app/reels";
import { CaretLeft, Heart } from "phosphor-react-native";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { type GestureResponderEvent, Platform, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeAreaView as TabSafeArea } from "react-native-screens/experimental";
import { reels } from "@/copy/reels";
import { istWhen } from "@/model/planTime";
import { Icon } from "@/ui/primitives/Icon";
import { IconButton } from "@/ui/primitives/IconButton";
import { dimOnPress } from "@/ui/primitives/press";
import { Text } from "@/ui/primitives/Text";
import { useColors } from "@/ui/theme";
import { HeartBurst } from "./HeartBurst";
import { InstagramEmbed } from "./InstagramEmbed";

export interface ShowPageProps {
  publicId: string;
  onBack: () => void;
}

export interface ReelPageProps {
  reel: Reel;
  width: number;
  height: number;
  /** The reel on screen. */
  active: boolean;
  /** Within one reel of the screen. */
  near: boolean;
  onToggleSave: (reel: Reel) => void;
  /** The show's page, drawn beside the reel: swiping left brings it in. It gets a way back to the reel. */
  ShowPage: ComponentType<ShowPageProps>;
}

/** The clear top of the foot's gradient, where it fades into the video (DESIGN.md, Reels). */
const FADE = 48;

/** Clear over the video, `app-scrim` where the text starts, the stage at the bottom edge where it meets the tab bar. */
const footFade = (scrim: string, stage: string) => `linear-gradient(to bottom, transparent 0px, ${scrim} ${FADE}px, ${stage} 100%)`;

/** Under the status bar: a shallow `app-scrim` that clears into the video, so the light status icons read over a bright frame. */
const topFade = (scrim: string) => `linear-gradient(to bottom, ${scrim} 0%, transparent 100%)`;

/** A second tap within this long makes a double tap, so a single tap waits this long before it plays or pauses. */
const DOUBLE_TAP_MS = 250;

/**
 * One reel, one screen tall, the video filling it with the show's line on a scrim at the foot, with the show it is about one swipe to the left. The reel and the show's page are two pages of a
 * sideways pager, so the swipe follows the finger and a swipe right (or the show's back button) returns to the reel.
 */
export function ReelPage({ reel, width, height, active, near, onToggleSave, ShowPage }: ReelPageProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const pager = useRef<ScrollViewInstance>(null);
  // Which reel the show is open for: a recycled page that now holds another reel reads as closed without a reset.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const showOpen = openFor === reel.id;
  // The heart a double tap popped, keyed so a second double tap starts a fresh one.
  const [burst, setBurst] = useState<{ key: number; x: number; y: number } | null>(null);
  // A tap pauses the reel; leaving it, by a swipe or another tab, forgets that, so it plays again on return.
  const [paused, setPaused] = useState(false);
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    if (!active) setPaused(false);
  }
  const firstTap = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (firstTap.current) clearTimeout(firstTap.current);
    },
    [],
  );

  const onTap = (event: GestureResponderEvent) => {
    const { locationX: x, locationY: y } = event.nativeEvent;
    if (firstTap.current) {
      clearTimeout(firstTap.current);
      firstTap.current = null;
      // A double tap saves, never unsaves, as in other reel apps; the heart button still removes a save.
      if (!reel.saved) onToggleSave(reel);
      setBurst({ key: Date.now(), x, y });
      return;
    }
    firstTap.current = setTimeout(() => {
      firstTap.current = null;
      setPaused((was) => !was);
    }, DOUBLE_TAP_MS);
  };
  const when = istWhen(reel.startsAt);

  // The list recycles pages: a page that now holds another reel starts on the video again.
  useEffect(() => {
    if (reel.id) pager.current?.scrollTo({ x: 0, animated: false });
  }, [reel.id]);

  const back = () => {
    pager.current?.scrollTo({ x: 0, animated: true });
    setOpenFor(null);
  };

  // A tap on the show's line does what the swipe left does.
  const openShow = () => {
    pager.current?.scrollTo({ x: width, animated: true });
    setOpenFor(reel.id);
  };

  return (
    <ScrollView
      ref={pager}
      horizontal
      pagingEnabled
      bounces={false}
      showsHorizontalScrollIndicator={false}
      onMomentumScrollEnd={(event) => setOpenFor(event.nativeEvent.contentOffset.x > width / 2 ? reel.id : null)}
      style={{ width, height }}
      testID="reel-page"
    >
      <View style={{ width, height }} className="bg-marquee">
        {/* Native tabs run content under the bar on iOS; the reel takes the bar's inset, so the video ends at its top and the stage
            behind the bar stays dark, which is what turns iOS 26's glass bar dark. Android already ends the screen above its bar. */}
        <TabSafeArea edges={{ bottom: Platform.OS === "ios" }} style={{ flex: 1 }}>
          <View className="flex-1">
            <InstagramEmbed shortcode={reel.shortcode} active={active && !showOpen && !paused} near={near} />
            <View
              pointerEvents="none"
              className="absolute inset-x-0 top-0"
              style={{ height: insets.top + FADE, backgroundImage: topFade(colors.scrim) }}
            />
            {burst ? <HeartBurst key={burst.key} x={burst.x} y={burst.y} onDone={() => setBurst(null)} /> : null}
            {/* The clear layer above the show's line takes every touch on the video: a swipe always moves the reels, and a tap plays
                or pauses. */}
            <View style={StyleSheet.absoluteFill}>
              <Pressable
                className="flex-1"
                accessibilityRole="button"
                accessibilityLabel={reels.video}
                accessibilityHint={reels.playPause}
                onPress={onTap}
                testID="reel-video"
              />
              <View
                className="flex-row items-end gap-3 px-4 pb-4"
                style={{ paddingTop: FADE, backgroundImage: footFade(colors.scrim, colors.marquee) }}
                testID="reel-foot"
              >
                <Pressable
                  className="min-w-0 flex-1"
                  accessibilityRole="button"
                  accessibilityLabel={reels.about(reel.showTitle, when)}
                  accessibilityHint={reels.openShow}
                  onPress={openShow}
                  style={dimOnPress}
                  testID="reel-show-line"
                >
                  <Text variant="title" className="text-on-photo" numberOfLines={2}>
                    {reel.showTitle}
                  </Text>
                  <Text variant="meta" tabular className="text-on-photo">
                    {when}
                  </Text>
                  <View className="flex-row items-center gap-1 pt-1" importantForAccessibility="no-hide-descendants">
                    <Icon icon={CaretLeft} size="sm" tone="onPhoto" />
                    <Text variant="label" className="text-on-photo">
                      {reels.swipeHint}
                    </Text>
                  </View>
                </Pressable>
                <IconButton
                  icon={Heart}
                  weight={reel.saved ? "fill" : "regular"}
                  label={reel.saved ? reels.saved : reels.save}
                  accessibilityState={{ selected: reel.saved }}
                  onPhoto
                  onPress={() => onToggleSave(reel)}
                  testID="reel-save"
                />
              </View>
            </View>
          </View>
        </TabSafeArea>
      </View>
      <View style={{ width, height }} className="bg-bg" testID="reel-show">
        {active || showOpen ? <ShowPage publicId={reel.showId} onBack={back} /> : null}
      </View>
    </ScrollView>
  );
}
