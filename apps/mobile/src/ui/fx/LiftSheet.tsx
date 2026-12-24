import { motion, springs } from "@turnout/design-tokens";
import { CaretLeft } from "phosphor-react-native";
import { type ReactNode, useEffect } from "react";
import { Modal, Pressable, useWindowDimensions, View } from "react-native";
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

export interface LiftSheetProps {
  title: string;
  /** Under the title. A drag on it moves the sheet too. */
  header?: ReactNode;
  /** The sheet is on an inner page: a back button stands before the title, and the system's back does the same. */
  onBack?: () => void;
  onClose: () => void;
  /** The panel is `<testID>-sheet`, what is behind it `<testID>-scrim`. */
  testID: string;
  /** `leave` lets the sheet go and then calls back, once. It answers false when the sheet is already going. */
  children: (leave: (then: () => void, after?: number) => boolean) => ReactNode;
}

/**
 * A tall sheet of glass under the stage's light. It comes up on a spring and follows a finger down from its top. Mount it to open it;
 * it calls back once it has gone.
 */
export function LiftSheet({ title, header, onBack, onClose, testID, children }: LiftSheetProps) {
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  const leaving = useSharedValue(false);
  const top = useLiftTop();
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
            onPress={close}
            testID={`${testID}-scrim`}
          />
        </Animated.View>
        <Animated.View
          className="flex-1 overflow-hidden rounded-t-sheet border-line border-x border-t bg-stage-raised"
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
      </GestureHandlerRootView>
    </Modal>
  );
}
