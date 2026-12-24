import { useContext, useEffect, useRef, useState } from "react";
import { Pressable, TextInput, type TextInputInstance, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { digitsOnly } from "@/model/phone";
import { AutoFocusContext, FOCUS_MS } from "./autoFocus";
import { cn } from "./cn";
import { fade, LIGHT } from "./fx/light";
import { Text } from "./primitives/Text";

export interface CodeEntryProps {
  value: string;
  onChangeText: (digits: string) => void;
  /** How many boxes. Six for the sign-in code. */
  length?: number;
  /** The accessible name of the whole field, for example "6 digit code". */
  label: string;
  /** Said after the label as the person types, for example "3 of 6 entered". */
  progress: string;
  /** The code is being checked: typing does nothing, and the keyboard stays up. */
  busy?: boolean;
  /** `value` was refused: its digits show muted, and the next key starts a new code. */
  refused?: boolean;
  autoFocus?: boolean;
  testID?: string;
}

const [HOT, MID] = LIGHT;
const EASE = Easing.out(Easing.cubic);
/** A wrong code shakes the row once, the way a head says no. */
const SHAKE = [-11, 10, -8, 6, -3, 0];

/** The digits put into `before`, wherever the caret was, to make `after`; null when that is not how `after` came about. */
function addedTo(before: string, after: string): string | null {
  for (let at = before.length; at >= 0; at--) {
    if (after.startsWith(before.slice(0, at)) && after.endsWith(before.slice(at))) {
      return after.slice(at, at + after.length - before.length);
    }
  }
  return null;
}

/**
 * Boxes for a one-time code. Each digit pops in and lights its box, so light runs along the row as it fills; the next box has the caret.
 * While the code is checked the digits are dots running in a wave, and a wrong one shakes the row and puts the light out. One see-through
 * text input over the boxes takes the typing, the paste and the keyboard's code suggestion, so a screen reader meets a single field and
 * not six.
 */
export function CodeEntry({
  value,
  onChangeText,
  length = 6,
  label,
  progress,
  busy = false,
  refused = false,
  autoFocus = false,
  testID,
}: CodeEntryProps) {
  const input = useRef<TextInputInstance>(null);
  const [focused, setFocused] = useState(false);
  const focusAllowed = useContext(AutoFocusContext);
  const takesFocus = autoFocus && focusAllowed;
  useEffect(() => {
    if (!takesFocus) return;
    const timer = setTimeout(() => input.current?.focus(), FOCUS_MS);
    return () => clearTimeout(timer);
  }, [takesFocus]);
  const digits = digitsOnly(value).slice(0, length);
  // The input itself is empty under a refused code. With six digits in it, a seventh key would read as the same six again.
  const typed = refused ? "" : digits;
  const next = Math.min(typed.length, length - 1);
  // The last full code the input held. The phone empties it a moment after the screen does, so a key pressed in between still
  // arrives with the old code around it.
  const lastFull = useRef("");
  useEffect(() => {
    if (digits.length === length) lastFull.current = digits;
  }, [digits, length]);

  // A pasted or autofilled code lands one box after the other; a typed digit lands at once.
  const [seen, setSeen] = useState({ digits, together: false });
  if (seen.digits !== digits) setSeen({ digits, together: digits.length - seen.digits.length > 1 });

  const still = useReducedMotion();
  const shake = useSharedValue(0);
  const wave = useSharedValue(0);
  useEffect(() => {
    if (refused && !still) shake.set(withSequence(...SHAKE.map((x) => withTiming(x, { duration: 55 }))));
  }, [refused, still, shake]);
  useEffect(() => {
    if (!busy || still) return;
    wave.set(0);
    wave.set(withRepeat(withTiming(1, { duration: 900, easing: Easing.linear }), -1));
    return () => cancelAnimation(wave);
  }, [busy, still, wave]);
  const row = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));

  // Text that is not taken is put back by React Native, because `value` stays what it was.
  const onText = (text: string) => {
    if (busy) return;
    const all = digitsOnly(text);
    const added = all.length > length ? addedTo(lastFull.current, all) : null;
    if (added !== null && added.length < length && typed.length === length) return;
    onChangeText((added ?? all).slice(0, length));
  };

  return (
    <View testID={testID}>
      <Animated.View style={row}>
        <Pressable
          accessible={false}
          onPress={() => input.current?.focus()}
          className="flex-row gap-2"
          importantForAccessibility="no-hide-descendants"
        >
          {Array.from({ length }, (_, i) => (
            <Box
              // The box count never changes, so the position is the identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: boxes are positional
              key={i}
              index={i}
              digit={digits[i] ?? ""}
              next={focused && !busy && i === next}
              busy={busy}
              refused={refused}
              wait={seen.together ? i * 45 : 0}
              wave={wave}
              testID={testID ? `${testID}-box-${i}` : undefined}
            />
          ))}
        </Pressable>
      </Animated.View>
      <TextInput
        ref={input}
        testID={testID ? `${testID}-input` : undefined}
        value={typed}
        onChangeText={onText}
        onKeyPress={({ nativeEvent }) => {
          // The input is empty, so Backspace changes no text and only the key tells.
          if (refused && !busy && nativeEvent.key === "Backspace") onChangeText("");
        }}
        // Not `disabled` and not `editable`: on Android either one disables the input, which closes the keyboard.
        accessibilityState={{ busy }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        importantForAutofill="yes"
        caretHidden
        selectionColor="transparent"
        accessibilityLabel={`${label}, ${progress}`}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        underlineColorAndroid="transparent"
        // The field only collects digits for the boxes above. At the largest text size Android drew its value through the
        // boxes: NativeWind's text-transparent did not reach the native text color, so the style sets it and the size stays fixed.
        allowFontScaling={false}
        style={{ color: "transparent" }}
        // See-through rather than at zero opacity: iOS and Android leave a view at alpha 0 out of the accessibility tree, so
        // VoiceOver, TalkBack and the Maestro flows could not reach the field.
        className="absolute inset-0 bg-transparent text-transparent"
      />
    </View>
  );
}

interface BoxProps {
  index: number;
  digit: string;
  next: boolean;
  busy: boolean;
  refused: boolean;
  /** The digit lands this much later, in ms. */
  wait: number;
  wave: SharedValue<number>;
  testID?: string;
}

function Box({ index, digit, next, busy, refused, wait, wave, testID }: BoxProps) {
  const still = useReducedMotion();
  const filled = digit !== "" && !refused;
  // `pop` is the digit's own entrance, `lit` the light that stays while it is there, and `flash` the spark as it lands.
  const pop = useSharedValue(1);
  const lit = useSharedValue(filled ? 1 : 0);
  const flash = useSharedValue(0);
  const dots = useSharedValue(0);
  const caret = useSharedValue(1);
  useEffect(() => {
    lit.set(withDelay(wait, withTiming(filled ? 1 : 0, { duration: filled ? 180 : 420, easing: EASE })));
  }, [filled, lit, wait]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: played when a digit lands, not when the wait changes under it
  useEffect(() => {
    if (digit === "" || still) return;
    pop.set(0);
    pop.set(withDelay(wait, withSpring(1, { damping: 10, stiffness: 260, mass: 0.7 })));
    flash.set(withDelay(wait, withSequence(withTiming(1, { duration: 70 }), withTiming(0, { duration: 520, easing: EASE }))));
  }, [digit, still, pop, flash]);
  useEffect(() => {
    if (refused && !still) flash.set(withSequence(withTiming(1, { duration: 60 }), withTiming(0, { duration: 700, easing: EASE })));
  }, [refused, still, flash]);
  useEffect(() => {
    dots.set(withDelay(busy ? 110 + wait : 0, withTiming(busy ? 1 : 0, { duration: 220, easing: EASE })));
  }, [busy, wait, dots]);
  useEffect(() => {
    if (!next || still) return;
    caret.set(1);
    caret.set(withRepeat(withTiming(0.1, { duration: 520, easing: Easing.inOut(Easing.quad) }), -1, true));
    return () => cancelAnimation(caret);
  }, [next, still, caret]);

  const glow = useAnimatedStyle(() => ({
    opacity: Math.min(1, lit.get() * 0.55 + flash.get() * 0.7) * (1 - dots.get() * 0.6),
    transform: [{ scale: 1 + flash.get() * 0.12 }],
  }));
  const face = useAnimatedStyle(() => ({ opacity: 1 - dots.get() * 0.75, transform: [{ scale: 1 - dots.get() * 0.12 }] }));
  const inside = useAnimatedStyle(() => ({ opacity: Math.min(1, lit.get() * 0.75 + flash.get() * 0.5) }));
  const number = useAnimatedStyle(() => ({
    opacity: Math.min(1, pop.get() * 2) * (1 - dots.get()),
    transform: [{ translateY: (1 - pop.get()) * 16 }, { scale: (0.3 + 0.7 * pop.get()) * (1 - dots.get() * 0.7) }],
  }));
  const dot = useAnimatedStyle(() => {
    const at = (wave.get() * 6 - index * 0.62 + 6) % 6;
    const up = at < 1.4 ? Math.sin((at / 1.4) * Math.PI) : 0;
    return {
      opacity: dots.get() * (0.45 + 0.55 * up),
      transform: [{ translateY: -13 * up }, { scale: dots.get() * (0.8 + 0.7 * up) }],
    };
  });
  const bar = useAnimatedStyle(() => ({ opacity: caret.get() }));
  return (
    <View className="min-h-16 flex-1" testID={testID}>
      <Animated.View
        className="absolute inset-0 rounded-field"
        style={[
          {
            backgroundImage: `linear-gradient(180deg, ${MID}, ${HOT})`,
            boxShadow: `0px 0px 20px 0px ${fade(MID, 0.45)}`,
          },
          glow,
        ]}
      />
      <Animated.View
        className={cn("absolute inset-px overflow-hidden rounded-field border bg-surface", next ? "border-ink" : "border-outline")}
        style={face}
        testID={testID ? `${testID}-face` : undefined}
      >
        <Animated.View
          className="absolute inset-0"
          style={[{ backgroundImage: `linear-gradient(180deg, ${fade(MID, 0)}, ${fade(MID, 0.2)} 72%, ${fade(HOT, 0.45)})` }, inside]}
        />
      </Animated.View>
      <View className="min-h-16 flex-1 items-center justify-center">
        <Animated.View style={number}>
          <Text variant="display" tabular className={refused ? "text-muted" : undefined}>
            {digit}
          </Text>
        </Animated.View>
        {next && digit === "" ? <Animated.View className="absolute h-7 w-0.5 rounded-pill bg-ink" style={bar} /> : null}
        <Animated.View
          className="absolute h-3 w-3 rounded-pill"
          style={[{ backgroundColor: HOT, boxShadow: `0px 0px 16px 3px ${fade(MID, 0.95)}` }, dot]}
        />
      </View>
    </View>
  );
}
