import { typography } from "@turnout/design-tokens";
import { CaretDown, CheckCircle } from "phosphor-react-native";
import { type ComponentRef, type Ref, useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { signin } from "@/copy/signin";
import { Burst } from "@/ui/fx/Burst";
import { fade, LIGHT } from "@/ui/fx/light";
import { Pop } from "@/ui/motion";
import { Press } from "@/ui/primitives/press";
import { Text } from "@/ui/primitives/Text";
import { useColors } from "@/ui/theme";
import { scalingFor } from "@/ui/typography";
import { countryRow, type PhoneDraft, phoneProgress } from "./phone";

const [HOT, MID] = LIGHT;
const EASE = Easing.out(Easing.cubic);
const SHAKE = [-11, 10, -8, 6, -3, 0];

export interface PhoneFieldProps {
  value: PhoneDraft;
  onChangeText: (text: string) => void;
  /** The country button was pressed. */
  onCountry: () => void;
  onSubmit: () => void;
  /** The line under the field, read with it. */
  hint: string;
  complete: boolean;
  sending: boolean;
  wrong: number;
  inputRef: Ref<ComponentRef<typeof TextInput>>;
}

/**
 * The country and the number, two controls over one light. The light is on while the number has the keyboard, jumps with each digit and
 * fills the number's box as it gets whole. A wrong number shakes the row.
 */
export function PhoneField({ value, onChangeText, onCountry, onSubmit, hint, complete, sending, wrong, inputRef }: PhoneFieldProps) {
  const colors = useColors();
  const still = useReducedMotion();
  const [focused, setFocused] = useState(false);
  const { name, dial, flag, iso } = countryRow(value.country);
  const progress = phoneProgress(value);

  const glow = useSharedValue(0);
  const beat = useSharedValue(0);
  const filled = useSharedValue(progress);
  const shake = useSharedValue(0);
  useEffect(() => {
    glow.set(withTiming(focused ? 1 : 0, { duration: 420, easing: EASE }));
  }, [focused, glow]);
  // Every key beats the light, also one that leaves the progress as it was.
  useEffect(() => {
    filled.set(withTiming(progress, { duration: 260, easing: EASE }));
    if (value.text !== "" && !still)
      beat.set(withSequence(withTiming(1, { duration: 60 }), withTiming(0, { duration: 420, easing: EASE })));
  }, [value.text, progress, still, filled, beat]);
  useEffect(() => {
    if (wrong > 0 && !still) shake.set(withSequence(...SHAKE.map((x) => withTiming(x, { duration: 55 }))));
  }, [wrong, still, shake]);

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));
  const glowStyle = useAnimatedStyle(() => ({
    opacity: glow.get() * (0.5 + 0.25 * filled.get() + 0.25 * beat.get()),
    transform: [{ scaleX: 1 + 0.012 * beat.get() }, { scaleY: 1 + 0.07 * beat.get() }],
  }));
  const fillStyle = useAnimatedStyle(() => ({
    opacity: 0.35 + 0.65 * filled.get(),
    transform: [{ translateX: `${(filled.get() - 1) * 100}%` }],
  }));

  return (
    <View className="mt-6">
      <Text variant="control" className="mb-2.5 font-semibold text-on-photo">
        {signin.phone.label}
      </Text>
      <Animated.View style={rowStyle}>
        <Animated.View
          className="absolute -inset-px rounded-featured"
          pointerEvents="none"
          style={[
            {
              backgroundImage: `linear-gradient(100deg, ${MID}, ${HOT} 55%, ${MID})`,
              boxShadow: `0px 0px 24px 1px ${fade(MID, 0.4)}`,
            },
            glowStyle,
          ]}
        />
        {/* At a large text size the number goes under the country instead of being squeezed beside it. */}
        <View className="flex-row flex-wrap gap-1.5">
          <Press
            effect="scaleSmall"
            onPress={onCountry}
            disabled={sending}
            accessibilityRole="button"
            accessibilityLabel={signin.phone.country(name, dial)}
            accessibilityHint={signin.phone.countryHint}
            className="min-h-16 flex-row items-center justify-center gap-2 rounded-card border border-line bg-stage-raised pr-3 pl-3.5"
            testID="phone-country"
          >
            <Flag iso={iso} flag={flag} />
            <Text variant="title" tabular className="text-on-photo">
              {`+${dial}`}
            </Text>
            <CaretDown size={14} color={colors.stageMuted} weight="bold" />
          </Press>
          <View className="min-h-16 grow basis-[180px] flex-row items-center overflow-hidden rounded-card border border-line bg-stage-raised pl-4">
            {/* Its front edge fades out, and that part is past the box once the number is whole. */}
            <Animated.View className="absolute inset-y-0 left-0 w-[130%]" pointerEvents="none" style={fillStyle}>
              <View
                className="absolute inset-0"
                style={{
                  backgroundImage: `linear-gradient(90deg, ${fade(MID, 0)}, ${fade(MID, 0.1)} 50%, ${fade(MID, 0.2)} 77%, ${fade(MID, 0)})`,
                }}
              />
              <View
                className="absolute inset-x-0 bottom-0 h-[3px]"
                style={{ backgroundImage: `linear-gradient(90deg, ${fade(MID, 0.3)}, ${HOT} 77%, ${fade(HOT, 0)})` }}
              />
            </Animated.View>
            <TextInput
              ref={inputRef}
              value={value.text}
              onChangeText={onChangeText}
              accessibilityLabel={signin.phone.label}
              accessibilityHint={hint}
              selectionColor={HOT}
              cursorColor={HOT}
              keyboardAppearance="dark"
              {...scalingFor("title")}
              className="flex-1 self-stretch py-2 font-sans font-semibold text-on-photo"
              // The size without the style's line height, which iOS adds above the letters, so typed text sits under the caret.
              style={{ fontSize: typography.title.fontSize, fontVariant: ["tabular-nums"] }}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              autoComplete="tel"
              // The keyboard stays up into the code step: `editable` or `disabled` would close it while sending, and so would Done.
              accessibilityState={{ busy: sending }}
              submitBehavior="submit"
              onSubmitEditing={onSubmit}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              testID="phone-input"
            />
            <View className={complete ? "px-3" : "px-3 opacity-0"} pointerEvents="none" testID={complete ? "phone-complete" : undefined}>
              <Burst on={complete}>
                <Pop on={complete}>
                  <CheckCircle size={26} color={HOT} weight="fill" />
                </Pop>
              </Burst>
            </View>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

/** The flag springs in when the country changes, picked or typed. */
function Flag({ iso, flag }: { iso: string; flag: string }) {
  const still = useReducedMotion();
  const at = useSharedValue(1);
  // The first flag is just there; a new one plays once.
  const shown = useRef(iso);
  useEffect(() => {
    if (shown.current === iso) return;
    shown.current = iso;
    if (still) return;
    at.set(0);
    at.set(withSpring(1, { damping: 9, stiffness: 190, mass: 0.8 }));
  }, [iso, still, at]);
  const style = useAnimatedStyle(() => ({
    transform: [{ scale: 0.2 + 0.8 * at.get() }, { rotateZ: `${(1 - at.get()) * -40}deg` }],
  }));
  return (
    <Animated.View style={style}>
      <Text variant="title" style={{ fontSize: 28, lineHeight: 34 }}>
        {flag}
      </Text>
    </Animated.View>
  );
}
