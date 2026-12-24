import type { Reel } from "@turnout/contract/app/reels";
import { CaretLeft, Heart, InstagramLogo, Play } from "phosphor-react-native";
import { type ComponentRef, type ComponentType, useEffect, useEffectEvent, useRef, useState } from "react";
import {
  AccessibilityInfo,
  BackHandler,
  type GestureResponderEvent,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import Animated, { type SharedValue, useAnimatedStyle, useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeAreaView as TabSafeArea } from "react-native-screens/experimental";
import { telemetry } from "@/analytics";
import { reels } from "@/copy/reels";
import { istDay, istWhen } from "@/model/planTime";
import { reelInstagramUrl } from "@/model/reelEmbed";
import { reelPlace } from "@/model/reelWatch";
import { useDeps } from "@/providers/AppProviders";
import { LitIcon } from "@/ui/LitIcon";
import { LitToggle } from "@/ui/LitToggle";
import { FadeIn } from "@/ui/motion";
import { Icon } from "@/ui/primitives/Icon";
import { IconButton } from "@/ui/primitives/IconButton";
import { Press } from "@/ui/primitives/press";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { useReduceMotion } from "@/ui/reduceMotion";
import { useColors } from "@/ui/theme";
import { HeartBurst } from "./HeartBurst";
import { InstagramEmbed } from "./InstagramEmbed";
import { ReelCover } from "./ReelWait";
import { useReelVisit } from "./useReelVisit";

export interface EventPageProps {
  eventId: string;
  /** The show has settled on screen. Before that the page is only prepared, as the finger drags towards it. */
  open: boolean;
  onBack: () => void;
}

export interface ReelPageProps {
  reel: Reel;
  /** Its place in the feed, 0 for the first, and how far the feed is scrolled: the words and the light on the reel follow the finger. */
  index: number;
  scroll: SharedValue<number>;
  width: number;
  height: number;
  /** The reel on screen. */
  active: boolean;
  /** The place of the reel that last settled on screen, which this may be. */
  settledIndex: number;
  /** The Reels tab is what the person sees. */
  onTab: boolean;
  /** Loaded: the reel on screen and the next one, while the tab is in front. */
  near: boolean;
  /** Buffer the video while it is not on screen (the next reel, once the one on screen has played a while). */
  prime: boolean;
  onToggleSave: (reel: Reel) => void;
  /** The show's page, drawn beside the reel: swiping left brings it in. It gets a way back to the reel. */
  EventPage: ComponentType<EventPageProps>;
}

/** The clear top of the foot's gradient, where it fades into the video (DESIGN.md, Reels). */
const FADE = 48;

/** Clear over the video, `app-scrim` where the text starts, the stage at the bottom edge where it meets the tab bar. */
const footFade = (scrim: string, stage: string) => `linear-gradient(to bottom, transparent 0px, ${scrim} ${FADE}px, ${stage} 100%)`;

/** Under the status bar: a shallow `app-scrim` that clears into the video, so the light status icons read over a bright frame. */
const topFade = (scrim: string) => `linear-gradient(to bottom, ${scrim} 0%, transparent 100%)`;

/** A second tap within this long makes a double tap, so a single tap waits this long before it plays or pauses. */
const DOUBLE_TAP_MS = 250;

/** How often a reel's embed is mounted again after its renderer died before the reel shows the fallback (DESIGN.md, Reels). */
const MAX_RESTARTS = 2;

/** The embed's health for one reel: `mount` keys the embed, so a retry or a restart is a fresh page. */
interface EmbedHealth {
  reelId: string;
  mount: number;
  restarts: number;
  failed: boolean;
}

const healthy = (reelId: string): EmbedHealth => ({ reelId, mount: 0, restarts: 0, failed: false });

const openOnInstagram = (shortcode: string) => void Linking.openURL(reelInstagramUrl(shortcode)).catch(() => undefined);

/**
 * One reel, one screen tall, the video filling it with the show's line on a scrim at the foot, with the show it is about one swipe to the left. The reel and the show's page are two pages of a
 * sideways pager, so the swipe follows the finger and a swipe right (or the show's back button) returns to the reel.
 */
export function ReelPage(props: ReelPageProps) {
  const { reel, index, settledIndex, onTab, scroll, width, height, active, near, prime, onToggleSave, EventPage } = props;
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const pager = useRef<ScrollViewInstance>(null);
  const showHeading = useRef<ComponentRef<typeof View>>(null);
  // Which reel the show is open for: a recycled page that now holds another reel reads as closed without a reset.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const showOpen = openFor === reel.id;
  // The show's page is mounted once the member starts towards it, so a reel that is only watched fetches nothing.
  const [showFor, setShowFor] = useState<string | null>(null);
  const [embed, setEmbed] = useState(() => healthy(reel.id));
  if (embed.reelId !== reel.id) setEmbed(healthy(reel.id));
  const embedFailed = embed.reelId === reel.id && embed.failed;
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
  // A date-only show's startsAt is IST midnight, a date anchor, not a time.
  const when = reel.isAllDay ? istDay(reel.startsAt) : istWhen(reel.startsAt);

  // The list recycles pages: a page that now holds another reel starts on the video again.
  useEffect(() => {
    if (reel.id) pager.current?.scrollTo({ x: 0, animated: false });
  }, [reel.id]);

  const back = () => {
    pager.current?.scrollTo({ x: 0, animated: !reduceMotion });
    setOpenFor(null);
  };

  // A tap on the show's line does what the swipe left does.
  const openShow = () => {
    setShowFor(reel.id);
    pager.current?.scrollTo({ x: width, animated: !reduceMotion });
    setOpenFor(reel.id);
  };

  // Android Back from the show returns to the reel, as the show's own back button does, instead of leaving the tab.
  const onBackPress = useEffectEvent(() => {
    back();
    return true;
  });
  useEffect(() => {
    if (!active || !showOpen) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", onBackPress);
    return () => subscription.remove();
  }, [active, showOpen]);

  // The show beside a reel is not a route, so its screen is named here, and the reel's again on the way back.
  const { prefs } = useDeps();
  const onShow = active && showOpen;
  const wasOnShow = useRef(false);
  useEffect(() => {
    if (onShow) telemetry(prefs).screen("reels/event");
    else if (active && wasOnShow.current) telemetry(prefs).screen("reels");
    wasOnShow.current = onShow;
  }, [active, onShow, prefs]);

  // A screen reader lands on the show's title when the show slides in.
  useEffect(() => {
    if (showOpen && showHeading.current) AccessibilityInfo.sendAccessibilityEvent(showHeading.current, "focus");
  }, [showOpen]);

  const onEmbedFail = () => setEmbed((was) => ({ ...was, failed: true }));
  const onEmbedGone = () =>
    setEmbed((was) =>
      was.restarts >= MAX_RESTARTS ? { ...was, failed: true } : { ...was, mount: was.mount + 1, restarts: was.restarts + 1 },
    );
  const retryEmbed = () => setEmbed((was) => ({ ...was, mount: was.mount + 1, restarts: 0, failed: false }));
  const playing = active && !showOpen && !paused;
  const [running, setRunning] = useState(false);
  useReelVisit({ reel, position: index + 1, place: reelPlace({ index, settledIndex, onTab, eventOpen: showOpen }), running });

  // Pages from the middle of the screen: 1 is the reel below, -1 the one above. The foot lags behind the page and the page goes into
  // the dark as it leaves. The video itself is never moved or scaled.
  const still = useReducedMotion();
  const foot = useAnimatedStyle(() => {
    const off = height > 0 ? scroll.get() / height - index : 0;
    return { opacity: Math.max(0, 1 - Math.abs(off) * 1.9), transform: [{ translateY: still ? 0 : -off * 150 }] };
  });
  const dark = useAnimatedStyle(() => ({ opacity: height > 0 ? Math.min(0.8, Math.abs(scroll.get() / height - index) * 1.1) : 0 }));

  return (
    <ScrollView
      ref={pager}
      horizontal
      pagingEnabled
      bounces={false}
      showsHorizontalScrollIndicator={false}
      onScrollBeginDrag={() => setShowFor(reel.id)}
      onMomentumScrollEnd={(event) => setOpenFor(event.nativeEvent.contentOffset.x > width / 2 ? reel.id : null)}
      style={{ width, height }}
      testID="reel-page"
    >
      <View
        style={{ width, height }}
        className="bg-marquee"
        accessibilityElementsHidden={showOpen}
        importantForAccessibility={showOpen ? "no-hide-descendants" : "auto"}
      >
        {/* Native tabs run content under the bar on iOS; the reel takes the bar's inset, so the video ends at its top and the stage
            behind the bar stays dark, which is what turns iOS 26's glass bar dark. Android already ends the screen above its bar. */}
        <TabSafeArea edges={{ bottom: Platform.OS === "ios" }} style={{ flex: 1 }}>
          <View className="flex-1">
            {near && !embedFailed ? (
              <InstagramEmbed
                key={`${reel.id}:${embed.mount}`}
                shortcode={reel.shortcode}
                active={playing}
                prime={prime}
                onFail={onEmbedFail}
                onRunning={setRunning}
                onGone={onEmbedGone}
                cover={(ready) => <ReelCover eventId={reel.eventId} title={reel.eventTitle} live={active && !showOpen} over={ready} />}
              />
            ) : embedFailed ? null : (
              // Its art is there before the video is asked for, so the tab does not open on a dark page.
              <ReelCover eventId={reel.eventId} title={reel.eventTitle} live={false} over={false} />
            )}
            <View
              pointerEvents="none"
              className="absolute inset-x-0 top-0"
              style={{ height: insets.top + FADE, backgroundImage: topFade(colors.scrim) }}
            />
            <Animated.View pointerEvents="none" className="absolute inset-0 bg-marquee" style={dark} />
            {paused && !embedFailed ? (
              <View pointerEvents="none" className="absolute inset-0 items-center justify-center" testID="reel-paused">
                <FadeIn>
                  <LitIcon icon={Play} />
                </FadeIn>
              </View>
            ) : null}
            {burst ? <HeartBurst key={burst.key} x={burst.x} y={burst.y} onDone={() => setBurst(null)} /> : null}
            {/* The clear layer above the show's line takes every touch on the video: a swipe always moves the reels, and a tap plays
                or pauses. */}
            <View style={StyleSheet.absoluteFill}>
              {embedFailed ? (
                <View className="flex-1 items-center justify-center gap-2 px-8" testID="reel-fallback">
                  <Text variant="body" className="text-center text-on-photo">
                    {reels.broken}
                  </Text>
                  <TextButton title={reels.retry} onPhoto onPress={retryEmbed} testID="reel-retry" />
                  <TextButton title={reels.viewOnInstagram} onPhoto link onPress={() => openOnInstagram(reel.shortcode)} />
                </View>
              ) : (
                <Pressable
                  className="flex-1"
                  accessibilityRole="button"
                  accessibilityLabel={playing ? reels.video.playing : reels.video.paused}
                  accessibilityHint={reels.playPause}
                  onPress={onTap}
                  testID="reel-video"
                />
              )}
              <View
                className="gap-1 px-4 pb-4"
                style={{ paddingTop: FADE, backgroundImage: footFade(colors.scrim, colors.marquee) }}
                testID="reel-foot"
              >
                <Animated.View className="flex-row items-end gap-3" style={foot}>
                  <Press
                    effect="dim"
                    className="min-w-0 flex-1"
                    accessibilityRole="button"
                    accessibilityLabel={reels.about(reel.eventTitle, when)}
                    accessibilityHint={reels.openShow}
                    onPress={openShow}
                    testID="reel-show-line"
                  >
                    <Text variant="title" className="text-on-photo" numberOfLines={2}>
                      {reel.eventTitle}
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
                  </Press>
                  {/* A recycled page that now holds a saved reel must not pop. */}
                  <LitToggle key={reel.id} on={reel.saved}>
                    <IconButton
                      icon={Heart}
                      on={reel.saved}
                      weight={reel.saved ? "fill" : "regular"}
                      label={reel.saved ? reels.saved : reels.save}
                      accessibilityState={{ selected: reel.saved }}
                      onPhoto
                      onPress={() => onToggleSave(reel)}
                      testID="reel-save"
                    />
                  </LitToggle>
                </Animated.View>
                <Animated.View className="self-start" style={foot}>
                  <TextButton
                    title={reels.viewOnInstagram}
                    icon={InstagramLogo}
                    onPhoto
                    link
                    onPress={() => openOnInstagram(reel.shortcode)}
                    className="px-0"
                    testID="reel-credit"
                  />
                </Animated.View>
              </View>
            </View>
          </View>
        </TabSafeArea>
      </View>
      <View
        style={{ width, height }}
        className="bg-bg"
        accessibilityElementsHidden={!showOpen}
        importantForAccessibility={showOpen ? "auto" : "no-hide-descendants"}
        testID="reel-show"
      >
        {/* Where a screen reader lands when the show slides in: the show's own page starts with a poster, not its title. */}
        <View
          ref={showHeading}
          accessible
          accessibilityRole="header"
          accessibilityLabel={reel.eventTitle}
          className="absolute left-0 top-0"
          style={{ width: 1, height: 1 }}
        />
        {showFor === reel.id || showOpen ? <EventPage eventId={reel.eventId} open={showOpen} onBack={back} /> : null}
      </View>
    </ScrollView>
  );
}
