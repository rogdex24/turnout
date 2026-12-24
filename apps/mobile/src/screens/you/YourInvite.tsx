import { useEffect } from "react";
import { useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import type { LitPageState } from "@/screens/LitPage";
import { InviteCard } from "@/ui/fx/InviteCard";
import { InviteBack, InviteFace } from "@/ui/fx/InviteFace";
import { fade, LIGHT } from "@/ui/fx/light";
import { useTilt } from "@/ui/fx/useTilt";
import { moments } from "@/ui/moments";

const GLOW = 520;
const [, mid] = LIGHT;
/** How far it is turned away before it comes round, in half turns, and how long after the page is left it goes there: out of sight. */
const AWAY = 0.8;
const GONE_MS = 600;
const SPIN = { damping: 13, stiffness: 55, mass: 1 };

/**
 * The person's own invite, with their name on it. It turns to its front each time the tab opens, follows the phone, and a tap spins it
 * round. A drag across turns it; a drag up or down still scrolls the page.
 */
export function YourInvite({ firstName, page }: { firstName: string | null; page: LitPageState }) {
  const window = useWindowDimensions();
  const still = useReducedMotion();
  const width = Math.round(Math.min(window.width * 0.58, 240));
  const tilt = useTilt(page.live);
  /** The front it is on or on its way to: two half turns for each time round. */
  const turns = useSharedValue(0);
  const turn = useSharedValue(still ? 0 : -AWAY);
  const lit = useSharedValue(still ? 1 : 0);
  const open = page.settled && page.focused;

  const spin = () => {
    turn.set(withSpring(turns.get(), SPIN));
    lit.set(3);
    lit.set(withTiming(1, { duration: 1300, easing: Easing.out(Easing.quad) }));
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `spin` only writes shared values; the card turns when the page opens, not on a new function
  useEffect(() => {
    if (!open || still) return;
    spin();
    return () => turn.set(withDelay(GONE_MS, withTiming(turns.get() - AWAY, { duration: 0 })));
  }, [open, still]);

  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd(() => {
      if (still) return;
      moments.selection();
      turns.set(turns.get() + 2);
      spin();
    });
  const across = tilt.drag.activeOffsetX([-10, 10]).failOffsetY([-10, 10]);

  const card = useAnimatedStyle(() => ({
    transform: [{ rotateZ: "-4deg" }, { scale: 1 + (lit.get() - 1) * 0.025 }],
  }));
  const glow = useAnimatedStyle(() => ({
    opacity: Math.min(1, 0.55 * lit.get()),
    transform: [{ scale: 0.86 + 0.12 * lit.get() }],
  }));
  return (
    <View className="items-center pb-4 pt-3">
      <Animated.View
        className="absolute"
        pointerEvents="none"
        style={[
          {
            width: GLOW,
            height: GLOW,
            top: -60,
            backgroundImage: `radial-gradient(circle closest-side, ${fade(mid, 0.42)}, ${fade(mid, 0.2)} 45%, ${fade(mid, 0)})`,
          },
          glow,
        ]}
      />
      <GestureDetector gesture={tap}>
        <Animated.View style={card} collapsable={false}>
          <InviteCard
            width={width}
            tilt={{ ...tilt, drag: across }}
            turn={turn}
            lit={lit}
            front={<InviteFace width={width} name={firstName ?? ""} />}
            back={<InviteBack width={width} />}
          />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
