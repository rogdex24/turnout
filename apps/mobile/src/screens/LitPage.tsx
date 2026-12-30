import { useIsFocused } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { type NativeScrollEvent, type NativeSyntheticEvent, ScrollView, View } from "react-native";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { BlurHeadline } from "@/ui/fx/BlurHeadline";
import { useSettled } from "@/ui/fx/useSettled";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { LIGHT_GONE, TabFade, TopEdge, TopLight } from "./home/TopLight";

export interface LitPageState {
  /** The page has been in front and draws smoothly: its entrance can begin. */
  settled: boolean;
  focused: boolean;
  /** In front and scrolled to where the light and the thing that moves by itself are on screen. */
  live: boolean;
  scroll: SharedValue<number>;
  onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}

/** What a page under the top light shares with its parts. A tab drawn before it is opened waits with its entrance. */
export function useLitPage(): LitPageState {
  const focused = useIsFocused();
  const [seen, setSeen] = useState(focused);
  if (focused && !seen) setSeen(true);
  const calm = useSettled(!useReducedMotion());
  const settled = calm && seen;
  const scroll = useSharedValue(0);
  const [atTop, setAtTop] = useState(true);
  return {
    settled,
    focused,
    live: focused && atTop && settled,
    scroll,
    onScroll: ({ nativeEvent }) => {
      scroll.set(nativeEvent.contentOffset.y);
      setAtTop(nativeEvent.contentOffset.y < LIGHT_GONE);
    },
  };
}

export interface LitPageProps {
  page: LitPageState;
  /** Where the light stands along the top, 0 to 1. */
  x?: number;
  /** A bar that stays while the page scrolls. */
  bar?: ReactNode;
  className?: string;
  /** The children are a list that scrolls by itself, with the page's own `onScroll`. */
  list?: boolean;
  testID: string;
  children: ReactNode;
}

/** A scrolling page with Home's living light behind its top. Its still picture is there at once, and it comes alive each time the page comes to the front. */
export function LitPage({ page, x = 0.8, bar, className, list = false, testID, children }: LitPageProps) {
  return (
    <View className="flex-1 bg-bg" testID={testID}>
      <TopLight x={x} up={page.settled && page.focused} on={page.live} scroll={page.scroll} />
      <SafeAreaView className="flex-1" edges={["top"]}>
        {bar}
        <View className="flex-1">
          {list ? (
            children
          ) : (
            <ScrollView
              contentContainerClassName={`grow pb-10 ${className ?? ""}`}
              contentInsetAdjustmentBehavior="automatic"
              onScroll={page.onScroll}
              scrollEventThrottle={16}
            >
              {children}
            </ScrollView>
          )}
          <TopEdge scroll={page.scroll} />
        </View>
      </SafeAreaView>
      <TabFade />
    </View>
  );
}

/** Long enough for the page that left to be out of sight. */
const GONE_MS = 600;

/** The large title of a tab. It is there on the page's first frame, a little low and large, and springs into its place. */
export function LitTitle({ page, title }: Pick<LitPageProps, "page"> & { title: string }) {
  const still = useReducedMotion();
  const up = page.settled && page.focused;
  const at = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) at.set(up ? withSpring(1, { damping: 20, stiffness: 150, mass: 0.9 }) : withDelay(GONE_MS, withTiming(0, { duration: 0 })));
  }, [up, still, at]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - at.get()) * 14 }, { scale: 1 + (1 - at.get()) * 0.03 }],
  }));
  return (
    <Animated.View className="px-4 pt-3" style={[{ transformOrigin: "left" }, style]}>
      <BlurHeadline lines={[title]} maxSize={64} />
    </Animated.View>
  );
}
