import { motion, springs } from "@turnout/design-tokens";
import { CaretLeft } from "phosphor-react-native";
import { type ReactNode, useEffect } from "react";
import { Keyboard, KeyboardAvoidingView, Modal, Pressable, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { common } from "@/copy/common";
import { cn } from "../cn";
import { IconButton } from "../primitives/IconButton";
import { Text } from "../primitives/Text";
import { fade, LIGHT } from "./light";

const [HOT, MID] = LIGHT;
/** The gap between the sheet and the status bar. */
const GAP = 12;

/** How far down the screen a lifted sheet starts, for a list in it that makes room for the keyboard. */
export function useLiftTop(): number {
  return useSafeAreaInsets().top + GAP;
}

/** The room a short sheet leaves under its last button, for the home bar. */
export function useLiftFoot(): number {
  return Math.max(useSafeAreaInsets().bottom, GAP);
}

export interface LiftSheetProps {
  title: string;
  /** Under the title. A drag on it moves the sheet too. */
  header?: ReactNode;
  /**
   * As tall as what it holds, and standing on the keyboard. Its foot pads itself by `useLiftFoot`. While the keyboard is up a press
   * behind the sheet only puts that away, so it does not take what was typed with it.
   */
  short?: boolean;
  /** The sheet is on an inner page: a back button stands before the title, and the system's back does the same. */
  onBack?: () => void;
  onClose: () => void;
  /** The panel is `<testID>-sheet`, what is behind it `<testID>-scrim`. */
  testID: string;
  /** `leave` lets the sheet go and then calls back, once. It answers false when the sheet is already going. */
  children: (leave: (then: () => void, after?: number) => boolean) => ReactNode;
}

/**
 * A sheet of glass under the stage's light, tall unless it is `short`. It comes up on a spring and follows a finger down from its top.
 * Mount it to open it; it calls back once it has gone.
 */
export function LiftSheet({ title, header, short = false, onBack, onClose, testID, children }: LiftSheetProps) {
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const leaving = useSharedValue(false);
  const top = useLiftTop();
  const foot = useLiftFoot();
  const travel = height - top;
  const open = useSharedValue(0);
  const drag = useSharedValue(0);

  useEffect(() => {
    open.set(still ? withTiming(1, { duration: motion.fadeMs }) : withSpring(1, springs.gentle));
  }, [open, still]);

  const leave = (then: () => void, after = 0) => {
    if (leaving.get()) return false;
    leaving.set(true);
    open.set(
      withDelay(
        after,
        withTiming(0, { duration: 240, easing: Easing.in(Easing.quad) }, () => {
          scheduleOnRN(then);
        }),
      ),
    );
    return true;
  };
  const close = () => void leave(onClose);

  const pull = Gesture.Pan()
    .activeOffsetY(8)
    .onUpdate((event) => {
      drag.set(Math.max(0, event.translationY));
    })
    .onEnd((event) => {
      if (event.translationY > 110 || event.velocityY > 800) scheduleOnRN(close);
      else drag.set(withSpring(0, springs.gentle));
    });

  const scrimStyle = useAnimatedStyle(() => ({ opacity: Math.min(1, open.get()) * (1 - 0.6 * Math.min(1, drag.get() / travel)) }));
  const panelStyle = useAnimatedStyle(() =>
    still ? { opacity: open.get() } : { transform: [{ translateY: Math.max(0, 1 - open.get()) * travel + drag.get() }] },
  );

  return (
    <Modal visible transparent animationType="none" onRequestClose={onBack ?? close} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View className="absolute inset-0 bg-scrim" style={scrimStyle}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={common.close}
            className="flex-1"
            onPress={() => (short && Keyboard.isVisible() ? Keyboard.dismiss() : close())}
            testID={`${testID}-scrim`}
          />
        </Animated.View>
        {/* A short sheet stands on the keyboard, and the home bar's room at its foot goes behind it. */}
        <KeyboardAvoidingView
          behavior="padding"
          enabled={short}
          keyboardVerticalOffset={GAP - foot}
          className="flex-1 justify-end"
          pointerEvents="box-none"
        >
          <Animated.View
            className={cn("overflow-hidden rounded-t-sheet border-line border-x border-t bg-stage-raised", short ? "shrink" : "flex-1")}
            style={[{ marginTop: top }, panelStyle]}
            testID={`${testID}-sheet`}
          >
            {/* Lit from its top edge, like glass held under the stage's light. */}
            <View
              className="absolute inset-x-0 top-0 h-72"
              pointerEvents="none"
              style={{
                backgroundImage: `radial-gradient(ellipse at 70% 0%, ${fade(MID, 0.22)}, ${fade(MID, 0)} 60%)`,
              }}
            />
            <View
              className="absolute inset-x-0 top-0 h-px"
              pointerEvents="none"
              style={{ backgroundImage: `linear-gradient(90deg, ${fade(HOT, 0)}, ${fade(HOT, 0.6)} 70%, ${fade(HOT, 0)})` }}
            />
            <GestureDetector gesture={pull}>
              <View className="px-5 pt-2.5">
                <View className="mb-4 h-1 w-10 self-center rounded-pill bg-on-photo opacity-40" accessible={false} />
                <View className="flex-row items-center">
                  {onBack ? (
                    <IconButton
                      icon={CaretLeft}
                      label={common.back}
                      onPress={onBack}
                      className="-my-2.5 -ml-3 mr-0.5"
                      testID={`${testID}-back`}
                    />
                  ) : null}
                  <Text variant="title-large" accessibilityRole="header" className="flex-1 text-on-photo">
                    {title}
                  </Text>
                </View>
                {header}
              </View>
            </GestureDetector>
            {children(leave)}
          </Animated.View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}
