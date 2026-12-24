import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Text } from "../primitives/Text";
import { fitName, NAME_LINE, WORD_GAP } from "./fitName";
import { fade, LIGHT } from "./light";

const [hot, mid] = LIGHT;
const FACE = "font-display font-black uppercase";

export interface PrintedNameProps {
  text: string;
  width: number;
  height: number;
  maxSize: number;
  /** The name is being typed: each new letter is stamped on hot and cools to white, and a caret waits after the last one. */
  typing?: boolean;
}

/** A name in the display face, as large as its box allows. It is decoration: what holds it says the name to a screen reader. */
export function PrintedName({ text, width, height, maxSize, typing = false }: PrintedNameProps) {
  const size = fitName(text, { width, height }, maxSize);
  const words = text.split(/\s+/).filter(Boolean);
  // Letters outside the Latin script join and stack, so such a word is stamped whole.
  const parts = words.map((word) => {
    const letters = Array.from(word);
    return letters.every((letter) => letter < "\u0250") ? letters : [word];
  });
  return (
    <View className="flex-row flex-wrap items-center" style={{ columnGap: size * WORD_GAP, width, minHeight: size * NAME_LINE }}>
      {parts.map((letters, w) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a letter is where it is in the name
        <View key={w} className="max-w-full flex-row flex-wrap items-center">
          {letters.map((letter, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a letter is where it is in the name
            <Letter key={`${i}${letter}`} letter={letter} size={size} stamp={typing} />
          ))}
          {typing && w === parts.length - 1 ? <Caret size={size} /> : null}
        </View>
      ))}
      {typing && words.length === 0 ? <Caret size={size} /> : null}
    </View>
  );
}

function Letter({ letter, size, stamp }: { letter: string; size: number; stamp: boolean }) {
  const still = useReducedMotion();
  const plays = stamp && !still;
  const at = useSharedValue(plays ? 0 : 1);
  const heat = useSharedValue(plays ? 1 : 0);
  useEffect(() => {
    if (!plays) return;
    at.set(withSpring(1, { damping: 11, stiffness: 210, mass: 0.8 }));
    heat.set(withTiming(0, { duration: 900, easing: Easing.in(Easing.quad) }));
  }, [plays, at, heat]);
  const place = useAnimatedStyle(() => ({
    opacity: Math.min(1, at.get() * 2.5),
    transform: [{ translateY: (1 - at.get()) * size * 0.35 }, { scale: 1.9 - 0.9 * at.get() }],
  }));
  const hotStyle = useAnimatedStyle(() => ({ opacity: heat.get() }));
  const style = { fontSize: size, lineHeight: Math.round(size * NAME_LINE) };
  return (
    <Animated.View style={place}>
      {stamp ? (
        <Animated.View
          className="absolute"
          style={[
            {
              top: -size * 0.4,
              bottom: -size * 0.4,
              left: -size * 0.6,
              right: -size * 0.6,
              backgroundImage: `radial-gradient(closest-side, ${fade(hot, 0.75)}, ${fade(mid, 0.4)} 45%, ${fade(mid, 0)})`,
            },
            hotStyle,
          ]}
        />
      ) : null}
      <Text allowFontScaling={false} className={`${FACE} text-on-photo`} style={style}>
        {letter}
      </Text>
      {stamp ? (
        <Animated.View className="absolute inset-0" style={hotStyle}>
          <Text allowFontScaling={false} className={FACE} style={[style, { color: hot }]}>
            {letter}
          </Text>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

function Caret({ size }: { size: number }) {
  const still = useReducedMotion();
  const on = useSharedValue(1);
  useEffect(() => {
    if (!still) on.set(withRepeat(withTiming(0.15, { duration: 520, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(on);
  }, [still, on]);
  const style = useAnimatedStyle(() => ({ opacity: on.get() }));
  return (
    <Animated.View
      className="rounded-pill"
      style={[
        {
          width: Math.max(3, size * 0.07),
          height: size * 0.74,
          marginLeft: size * 0.06,
          backgroundColor: hot,
          boxShadow: `0 0 14px ${fade(mid, 0.9)}`,
        },
        style,
      ]}
    />
  );
}
