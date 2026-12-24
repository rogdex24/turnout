import { colors, motion } from "@turnout/design-tokens";
import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useEventCopy } from "@/api/eventCopy";
import { DotsToTick } from "@/ui/fx/DotsToTick";
import { fade } from "@/ui/fx/light";
import { Sheen } from "@/ui/fx/Sheen";
import { EDGE } from "@/ui/IconWell";
import { PosterArt } from "@/ui/PosterArt";

const { marquee, onPhoto } = colors.dark;

export interface ReelWaitProps {
  title?: string;
  category?: string;
  /** On screen: a slow streak crosses the art and the dots run. */
  live: boolean;
}

/** What stands on the stage until there is a video: poster art, close up, on its category's ground. Decoration, with no words of its own. */
export function ReelWait({ title = "", category = "", live }: ReelWaitProps) {
  return (
    <View
      className="absolute inset-0 items-center justify-center overflow-hidden bg-marquee"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="reel-wait"
    >
      <View className="absolute inset-0" style={{ transformOrigin: "80% 12%", transform: [{ scale: 1.9 }] }}>
        <PosterArt title={title} category={category} height={336} />
      </View>
      <View
        className="absolute inset-0"
        style={{ backgroundImage: `linear-gradient(180deg, ${fade(marquee, 0.1)}, ${fade(marquee, 0.45)} 50%, ${marquee})` }}
      />
      {live ? (
        <>
          <Sheen color={onPhoto} strength={0.1} times={-1} delay={200} className="" />
          <View
            className="items-center justify-center rounded-pill px-3 py-3"
            style={{ backgroundColor: fade(marquee, 0.55), boxShadow: EDGE }}
          >
            <DotsToTick color={onPhoto} />
          </View>
        </>
      ) : null}
    </View>
  );
}

/** The wait over one reel's video. The art is its event's when a list on the phone says what kind it is. It fades off a video that is there. */
export function ReelCover({ eventId, title, live, over }: { eventId: string; title: string; live: boolean; over: boolean }) {
  const category = useEventCopy(eventId, false)?.category;
  const [gone, setGone] = useState(false);
  const shown = useSharedValue(1);
  useEffect(() => {
    if (!over) return;
    shown.set(
      withTiming(0, { duration: motion.fadeMs * 2, reduceMotion: ReduceMotion.Never }, (finished) => {
        if (finished) scheduleOnRN(setGone, true);
      }),
    );
  }, [over, shown]);
  const style = useAnimatedStyle(() => ({ opacity: shown.get() }));
  if (gone) return null;
  return (
    <Animated.View className="absolute inset-0" pointerEvents="none" style={style}>
      <ReelWait title={title} category={category} live={live} />
    </Animated.View>
  );
}
