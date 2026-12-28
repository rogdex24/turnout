import { colors, gutter, sizes } from "@turnout/design-tokens";
import { GlassView } from "expo-glass-effect";
import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { fade, LIGHT } from "@/ui/fx/light";
import { Sheen } from "@/ui/fx/Sheen";
import { Stage, useScene } from "@/ui/fx/Stage";
import { PAGE_REST } from "@/ui/fx/useLoopClock";
import { useGlass } from "@/ui/glass";
import { POSTER_HEIGHT, Poster, type PosterProps, usePhoto } from "@/ui/Poster";
import { Text } from "@/ui/primitives/Text";
import { displayFaceStyle } from "@/ui/textScale";

const { bg, stage, onPhoto } = colors.dark;
const HERO = POSTER_HEIGHT.hero;
/** The page's light: it starts behind the foot of the poster and is gone this far down. */
const LIGHT_TOP = HERO - 90;
const LIGHT_HEIGHT = 620;
/** The scroll at which nothing of the light, the bulbs or the poster is on screen. */
const LIGHT_GONE = LIGHT_TOP + LIGHT_HEIGHT;
/** The scroll at which the poster's title is gone and the bar's takes over. */
const TITLE_GONE = 165;
/** The date band, its middle being where the light stands. */
const BAND = 56;
const BAR = sizes.hitMin + 8;

const LIGHT_AT = { x: 0.5, y: (HERO - LIGHT_TOP + BAND / 2) / LIGHT_HEIGHT };

/** The scroll of a page under a `Hero`, and what its parts ask of it. */
export function usePageScroll() {
  const scroll = useSharedValue(0);
  const ended = useSharedValue(false);
  const content = useRef<ComponentRef<typeof View>>(null);
  const onScroll = useAnimatedScrollHandler((moved) => {
    scroll.set(moved.contentOffset.y);
    ended.set(moved.contentOffset.y + moved.layoutMeasurement.height >= moved.contentSize.height - 1);
  });
  const [atTop, setAtTop] = useState(true);
  useAnimatedReaction(
    () => scroll.get() < LIGHT_GONE,
    (now, before) => {
      if (before !== null && now !== before) scheduleOnRN(setAtTop, now);
    },
  );
  return { scroll, ended, content, onScroll, atTop };
}

/**
 * The poster's light on the page under it. It comes up as the page opens and moves with the scroll. It stands behind the scroll view and
 * not in it: iOS draws a canvas over a neighbour that turns in 3D, as an arriving section does.
 */
export function PageLight({ on, scroll }: { on: boolean; scroll: SharedValue<number> }) {
  const follow = useAnimatedStyle(() => ({ transform: [{ translateY: -scroll.get() }] }));
  return (
    <Animated.View
      className="absolute inset-x-0"
      style={[{ top: LIGHT_TOP, height: LIGHT_HEIGHT }, follow]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="event-light"
    >
      <Stage on={on} rest={PAGE_REST} start={{ ...LIGHT_AT }}>
        <Place />
        {/* Held darker where the words stand, and down to the page's own color at its foot. */}
        <View
          className="absolute inset-0"
          style={{
            backgroundImage: `linear-gradient(180deg, ${fade(bg, 0)} ${HERO - LIGHT_TOP + BAND}px, ${fade(bg, 0.34)} ${HERO - LIGHT_TOP + BAND + 44}px, ${fade(bg, 0.5)} 60%, ${bg})`,
          }}
        />
      </Stage>
    </Animated.View>
  );
}

function Place() {
  useScene({ level: 0.28, ...LIGHT_AT });
  return null;
}

export type HeroPoster = Pick<PosterProps, "title" | "category" | "subLine" | "cover"> & { imageUrl: string | null };

/** The poster at the top of an event's page or a place's. It grows as the page is pulled down, moves slower than the page under a scroll, and its title gives way to the bar's. */
export function Hero({ poster, scroll }: { poster: HeroPoster; scroll: SharedValue<number> }) {
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const still = useReducedMotion();
  const settle = useSharedValue(0);
  const { photo, onPhotoError } = usePhoto(poster.imageUrl);
  useEffect(() => {
    settle.set(withTiming(1, { duration: 1100, easing: Easing.bezier(0.16, 1, 0.3, 1) }));
  }, [settle]);
  const pull = useAnimatedStyle(() => {
    const y = Math.min(0, scroll.get());
    return { transform: [{ translateY: y / 2 }, { scale: 1 - y / HERO }] };
  });
  const art = useAnimatedStyle(() => ({
    transform: [{ translateY: still ? 0 : Math.max(0, scroll.get()) * 0.48 }, { scale: still ? 1 : 1.2 - 0.2 * settle.get() }],
  }));
  const words = useAnimatedStyle(() => {
    const gone = Math.max(0, Math.min(1, scroll.get() / TITLE_GONE));
    if (scroll.get() < 0) {
      // Only the art grows as the page is pulled: the words keep their size and their place at the left.
      const grown = 1 - scroll.get() / HERO;
      return {
        opacity: 1,
        transformOrigin: "left bottom",
        transform: [{ translateX: ((1 - 1 / grown) * (width - 2 * gutter.page)) / 2 }, { scale: 1 / grown }],
      };
    }
    return {
      opacity: 1 - gone ** 2,
      transformOrigin: "left bottom",
      transform: [{ translateY: still ? 0 : gone * 34 + (1 - settle.get()) * 26 }, { scale: still ? 1 : 1 - 0.42 * gone }],
    };
  });
  return (
    <Animated.View className="overflow-hidden" style={pull}>
      <Poster
        variant="hero"
        {...poster}
        imageUrl={photo}
        onPhotoError={onPhotoError}
        moving={{ art, words, below: top + BAR }}
        className="rounded-none"
      />
      <Sheen color={onPhoto} strength={0.18} times={1} delay={650} className="" />
    </Animated.View>
  );
}

/** One bulb in three is lit at a time, so the light runs along the band. */
const STEPS = [0, 1, 2] as const;
const BULBS = 27;

function Bulbs({ clock }: { clock: SharedValue<number> }) {
  return (
    <View className="mx-2.5 h-1" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {STEPS.map((step) => (
        <BulbStep key={step} step={step} clock={clock} />
      ))}
    </View>
  );
}

function BulbStep({ step, clock }: { step: number; clock: SharedValue<number> }) {
  const [hot] = LIGHT;
  const style = useAnimatedStyle(() => {
    const at = (clock.get() * 1.5 + 1 - step / 3) % 1;
    return { opacity: 0.32 + 0.68 * Math.max(0, 1 - at * 1.7) };
  });
  const bulbs = Array.from({ length: Math.ceil((BULBS - step) / 3) }, (_, i) => i * 3 + step);
  return (
    <Animated.View className="absolute inset-0" style={style}>
      {bulbs.map((bulb) => (
        <View
          key={bulb}
          className="absolute -ml-0.5 size-1 rounded-pill bg-on-photo"
          style={{ left: `${(bulb / (BULBS - 1)) * 100}%`, boxShadow: `0 0 5px 1px ${fade(hot, 0.7)}` }}
        />
      ))}
    </Animated.View>
  );
}

/** The date band. A loud moment (one of two), dark in both themes. The bulbs are for looks only and hidden from screen readers. */
export function Marquee({ when, clock }: { when: string; clock: SharedValue<number> }) {
  return (
    <View
      accessible
      accessibilityLabel={when}
      className="h-14 justify-between bg-marquee py-1.5"
      style={{ boxShadow: `inset 0 1px 0 ${fade(onPhoto, 0.12)}, inset 0 -1px 0 ${fade(onPhoto, 0.12)}` }}
      testID="event-marquee"
      importantForAccessibility="yes"
    >
      <Bulbs clock={clock} />
      <Text variant="display-band" className="text-center uppercase text-on-photo" tabular importantForAccessibility="no">
        {when}
      </Text>
      <Bulbs clock={clock} />
    </View>
  );
}

/**
 * What stays at the top: a shade that keeps the status bar readable, then the bar with the event's name, which comes down once the
 * poster's title is gone. Its name is the poster's again, so a screen reader is not told twice. The buttons stand outside anything
 * that fades: glass does not draw inside a fade.
 */
export function TopBar({ title, scroll, left, right }: { title: string; scroll: SharedValue<number>; left: ReactNode; right?: ReactNode }) {
  const { top } = useSafeAreaInsets();
  const glass = useGlass();
  const still = useReducedMotion();
  const height = top + BAR;
  // It comes all the way or not at all, so a page that stops here never shows both titles.
  const shown = useDerivedValue(() => withTiming(scroll.get() > TITLE_GONE ? 1 : 0, { duration: 320, easing: Easing.out(Easing.cubic) }));
  const drop = useAnimatedStyle(() => ({ transform: [{ translateY: (shown.get() - 1) * (height + 24) }] }));
  const name = useAnimatedStyle(() => {
    const at = shown.get();
    return { opacity: at ** 2, transform: still ? [] : [{ translateY: (1 - at) * (height + 10) }, { scale: 1.7 - 0.7 * at }] };
  });
  return (
    <View className="absolute inset-x-0 top-0 z-10" style={{ height: height + 28 }} pointerEvents="box-none">
      <View
        className="absolute inset-x-0 top-0"
        pointerEvents="none"
        style={{
          height: top + 28,
          backgroundImage: `linear-gradient(180deg, ${fade(stage, 0.62)}, ${fade(stage, 0.36)} ${top}px, ${fade(stage, 0)})`,
        }}
      />
      <Animated.View
        className="absolute inset-x-0 top-0"
        pointerEvents="none"
        style={[{ height, boxShadow: `0 1px 0 ${fade(onPhoto, 0.12)}` }, drop]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        testID="event-top-bar"
      >
        {glass ? (
          <GlassView glassEffectStyle="regular" colorScheme="dark" tintColor={fade(stage, 0.55)} style={StyleSheet.absoluteFill} />
        ) : (
          <View className="absolute inset-0" style={{ backgroundColor: fade(stage, 0.94) }} />
        )}
        <Animated.View className="flex-1 justify-center" style={[{ paddingTop: top, paddingHorizontal: BAR + 12 }, name]}>
          <BarTitle>{title}</BarTitle>
        </Animated.View>
      </Animated.View>
      <View className="absolute left-2" style={{ top: top + 4 }}>
        {left}
      </View>
      {right ? (
        <View className="absolute right-2" style={{ top: top + 4 }}>
          {right}
        </View>
      ) : null}
    </View>
  );
}

/** How far a long name runs into the dark at the right of the bar. */
const RUN_OUT = 52;

/** The name on one line, in the middle of the bar. One that is too long runs out into the dark, with no three dots. */
function BarTitle({ children }: { children: string }) {
  const [room, setRoom] = useState(0);
  const [wide, setWide] = useState(0);
  return (
    <View>
      {/* A line in a sideways scroller takes the width it needs, so its true width is known. It never scrolls. */}
      <ScrollView
        horizontal
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ minWidth: "100%", justifyContent: "center" }}
        onLayout={(e) => setRoom(e.nativeEvent.layout.width)}
        onContentSizeChange={setWide}
        testID="event-bar-title"
      >
        <Text
          variant="body"
          allowFontScaling={false}
          numberOfLines={1}
          className="font-display font-extrabold uppercase text-on-photo"
          style={displayFaceStyle("display-numeral", 24)}
        >
          {children}
        </Text>
      </ScrollView>
      {wide > room + 1 ? (
        <View
          className="absolute -inset-y-2"
          style={{
            right: -RUN_OUT / 2,
            width: RUN_OUT * 1.5,
            backgroundImage: `linear-gradient(90deg, ${fade(stage, 0)}, ${fade(stage, 0.94)} 58%, ${fade(stage, 0.94)} 68%, ${fade(stage, 0)})`,
          }}
          testID="event-title-run-out"
        />
      ) : null}
    </View>
  );
}
