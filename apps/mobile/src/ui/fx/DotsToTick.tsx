import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  type SharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const DOTS = [0, 1, 2, 3];
const GAP = 12;
const TICK = 26;

/** Four dots that run in a wave while work is under way. When it is `done` they meet in the middle and draw a tick. */
export function DotsToTick({ done = false, color }: { done?: boolean; color: string }) {
  const still = useReducedMotion();
  const wave = useSharedValue(0);
  const meet = useSharedValue(0);
  const draw = useSharedValue(0);
  useEffect(() => {
    if (done) {
      cancelAnimation(wave);
      meet.set(withTiming(1, { duration: 180, easing: Easing.in(Easing.quad) }));
      draw.set(withDelay(160, withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) })));
      return;
    }
    meet.set(0);
    draw.set(0);
    wave.set(0);
    if (!still) wave.set(withRepeat(withTiming(1, { duration: 900, easing: Easing.linear }), -1));
    return () => cancelAnimation(wave);
  }, [done, still, wave, meet, draw]);
  const tick = useAnimatedProps(() => ({ strokeDashoffset: TICK * (1 - draw.get()), opacity: draw.get() > 0 ? 1 : 0 }));
  return (
    <View className="h-5 w-14 items-center justify-center" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {DOTS.map((i) => (
        <Dot key={i} index={i} wave={wave} meet={meet} color={color} />
      ))}
      <Svg width={24} height={24} viewBox="0 0 24 24" style={{ position: "absolute" }}>
        <AnimatedPath
          d="M4.5 12.5 L10 18 L20 7"
          stroke={color}
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          strokeDasharray={TICK}
          animatedProps={tick}
        />
      </Svg>
    </View>
  );
}

function Dot({ index, wave, meet, color }: { index: number; wave: SharedValue<number>; meet: SharedValue<number>; color: string }) {
  const style = useAnimatedStyle(() => {
    const at = (wave.get() * 4 - index * 0.55 + 4) % 4;
    const up = at < 1 ? Math.sin(at * Math.PI) : 0;
    return {
      opacity: 1 - meet.get(),
      transform: [{ translateX: (index - 1.5) * GAP * (1 - meet.get()) }, { translateY: -7 * up }, { scaleY: 1 + 0.7 * up }],
    };
  });
  return <Animated.View className="absolute h-1.5 w-1.5 rounded-pill" style={[{ backgroundColor: color }, style]} />;
}
