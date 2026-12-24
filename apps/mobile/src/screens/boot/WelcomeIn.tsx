import { useIsFetching } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { ScopedTheme } from "uniwind";
import { queryKeys } from "@/api/keys";
import { invite } from "@/copy/invite";
import { Aurora } from "@/ui/fx/Aurora";
import { BlurHeadline } from "@/ui/fx/BlurHeadline";
import { cardSpot } from "@/ui/fx/cardSpot";
import { CARD_RATIO, InviteCard } from "@/ui/fx/InviteCard";
import { InviteBack, InviteFace } from "@/ui/fx/InviteFace";
import { fade, LIGHT } from "@/ui/fx/light";
import { useSettled, WhenCalm } from "@/ui/fx/useSettled";
import { useTilt } from "@/ui/fx/useTilt";
import { moments } from "@/ui/moments";

/** The light of the name step, as a gradient, until the living one has drawn. */
const GLOW = `radial-gradient(circle at 50% 10%, ${LIGHT[1]}, ${LIGHT[2]} 34%, ${fade(LIGHT[2], 0)} 62%)`;
/** The card comes up and turns over. Under it Home's events arrive and come to rest in the same time, then the light opens onto them. */
const UP_MS = 950;
/** A slow network does not hold it longer than this. */
const LONGEST_MS = 2600;
const OPEN_MS = 900;
/** A touch opens it at once, a little quicker. */
const CUT_MS = 450;

/** Someone just came in: signed up, or signed in on this phone again. */
export interface Arrival {
  name: string;
  back: boolean;
}

/**
 * The moment after signing in. The card flies up with its name, the light floods, and Home shows through it. Home is mounted and loading
 * under it the whole time. A touch ends it early.
 */
export function WelcomeIn({ name, back, onDone }: Arrival & { onDone: () => void }) {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const settled = useSettled(!still);
  const [leaving, setLeaving] = useState(false);
  const [shown, setShown] = useState(false);
  const [from] = useState(cardSpot);
  const cardWidth = Math.round(Math.min(width * 0.66, (height * 0.46) / CARD_RATIO));
  const tilt = useTilt();
  const cover = useSharedValue(0);
  const up = useSharedValue(0);
  const open = useSharedValue(0);
  const turn = useSharedValue(0);
  // The name step left its foil bright.
  const lit = useSharedValue(from ? 2.4 : 1);
  const level = useSharedValue(0.38);
  const x = useSharedValue(0.5);
  const y = useSharedValue(0.1);
  const loading = useIsFetching({ queryKey: queryKeys.eventsHome() }) > 0;

  const leave = (ms: number) => {
    setLeaving(true);
    open.set(
      withTiming(1, { duration: ms, easing: still ? Easing.linear : Easing.bezier(0.45, 0, 0.55, 1) }, (finished) => {
        if (finished) scheduleOnRN(onDone);
      }),
    );
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: played once, when the screen draws smoothly
  useEffect(() => {
    cover.set(withTiming(1, { duration: 140 }));
    if (!settled) return;
    if (!back) moments.entered();
    lit.set(withTiming(1, { duration: UP_MS }));
    up.set(still ? 1 : withSpring(1, { damping: 16, stiffness: 95, mass: 1 }));
    if (!still) {
      turn.set(withSpring(2, { damping: 18, stiffness: 60, mass: 1 }));
      level.set(withTiming(0.95, { duration: UP_MS, easing: Easing.bezier(0.3, 0, 0.1, 1) }));
      y.set(withTiming(0.62, { duration: UP_MS }));
    }
  }, [settled]);
  useEffect(() => {
    if (!settled) return;
    const timer = setTimeout(() => setShown(true), loading ? LONGEST_MS : UP_MS);
    return () => clearTimeout(timer);
  }, [settled, loading]);

  const reach = Math.hypot(width, height) * 0.62;
  const iris = useDerivedValue(() => (still ? 0 : open.get() * reach));
  const all = useAnimatedStyle(() => ({ opacity: still ? cover.get() * (1 - open.get()) : 1 }));
  // Only the scene fades in. The card is the one the name was typed on, so it stays lit all the way.
  const scene = useAnimatedStyle(() => ({ opacity: cover.get() }));
  // The page color is under the light until the light is cut open.
  const ground = useAnimatedStyle(() => ({ opacity: open.get() > 0 && !still ? 0 : 1 }));
  const card = useAnimatedStyle(() => {
    const at = up.get();
    const away = still ? 0 : open.get();
    const start = from ?? { x: width / 2, y: height * 1.5, width: cardWidth };
    return {
      // Gone before the ring of light gets to where it hangs.
      opacity: 1 - Math.max(0, Math.min(1, (away - 0.12) / 0.38)),
      transform: [
        { translateX: (1 - at) * (start.x - width / 2) },
        { translateY: (1 - at) * (start.y - height / 2) - 24 * at - away * height * 0.62 },
        { rotateZ: `${-3 + away * 10}deg` },
        { scale: (1 - at) * (start.width / cardWidth) + at + away * 0.2 },
      ],
    };
  });
  const words = useAnimatedStyle(() => ({ opacity: still ? 1 : Math.max(0, 1 - open.get() * 4) }));
  return (
    <Animated.View
      className="absolute inset-0"
      style={all}
      pointerEvents={leaving ? "none" : "auto"}
      onTouchStart={() => leave(CUT_MS)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="welcome-in"
    >
      <ScopedTheme theme="dark">
        <Animated.View className="absolute inset-0" style={scene}>
          <Animated.View className="absolute inset-0 bg-stage" style={[{ backgroundImage: GLOW }, ground]} />
          <Aurora level={level} x={x} y={y} iris={iris} />
        </Animated.View>
        <View className="absolute inset-0 items-center justify-center">
          <Animated.View style={card}>
            <InviteCard
              width={cardWidth}
              tilt={tilt}
              turn={turn}
              lit={lit}
              front={<InviteFace width={cardWidth} name={name} />}
              back={<InviteBack width={cardWidth} />}
            />
          </Animated.View>
        </View>
        <Animated.View
          className="absolute inset-x-5"
          style={[{ top: height / 2 + (cardWidth * CARD_RATIO) / 2 + 8 }, words]}
          pointerEvents="none"
        >
          <BlurHeadline lines={[back ? invite.welcomeBack : invite.youreIn]} maxSize={height * 0.14} delay={240} />
        </Animated.View>
      </ScopedTheme>
      {/* Home builds its rows under the card, and frames drop while it does. The way through opens once they stop, or nobody sees it. */}
      {shown && !leaving ? <WhenCalm then={() => leave(still ? 250 : OPEN_MS)} /> : null}
    </Animated.View>
  );
}
