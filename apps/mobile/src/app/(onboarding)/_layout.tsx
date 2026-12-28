// Board: B16.1
import { DarkTheme, Stack, ThemeProvider, usePathname } from "expo-router";
import { type ComponentRef, useEffect, useEffectEvent, useRef, useState } from "react";
import { Keyboard, TextInput } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { releaseSplash } from "@/providers/splash";
import { useStep } from "@/providers/step";
import { SignInFlowProvider } from "@/screens/signin/SignInFlow";
import { Stage } from "@/ui/fx/Stage";
import { LeaveProvider, useStepFade } from "@/ui/fx/useStepFade";

const SPLASH_LATEST_MS = 2000;
/** The navigator paints its own ground behind the screens; here it must be clear, or it hides the light. */
const CLEAR = { ...DarkTheme, colors: { ...DarkTheme.colors, background: "transparent" } };

/**
 * One step's screens are open at a time. The router moves a person to the open one when the step changes, so a screen from an earlier step
 * cannot be reached by back or by link. They all stand on one stage and the light behind them flows on. The screens are clear, so the
 * system never moves two of them over each other: `useStepFade` takes one out and brings the next in.
 */
export default function OnboardingLayout() {
  const next = useStep();
  const path = usePathname();
  const { shown, leave, arrived } = useStepFade(path);
  // Between the phone number and the code no field has the keyboard for a moment, and it would close. This one holds it.
  const keeper = useRef<ComponentRef<typeof TextInput>>(null);
  const change = (then: () => void) => {
    if (Keyboard.isVisible()) keeper.current?.focus();
    leave(then);
  };
  const [step, setStep] = useState(next);
  const moveOn = useEffectEvent(() => leave(() => setStep(next)));
  // `path` too: a step that changed while the last one was still on its way in or out has its turn after it.
  useEffect(() => {
    if (step === next) return;
    // Only the profile has a field. On Android the code's number pad would stay up over the next screen and cover its button.
    if (next !== "profile") Keyboard.dismiss();
    // Coming in is not a step: `WelcomeIn` takes the card from the last one, which must still be lit.
    if (next !== "done") moveOn();
  }, [step, next, path]);
  // The splash holds the first frame until the phone has put up the first screen, which starts with the same one (`transitionEnd`
  // below). React is done with that screen up to half a second before it is there. This is for a phone that never says so.
  useEffect(() => {
    const timer = setTimeout(releaseSplash, SPLASH_LATEST_MS);
    return () => clearTimeout(timer);
  }, []);
  const words = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return (
    <SignInFlowProvider>
      <Stage>
        <LeaveProvider value={change}>
          <TextInput
            ref={keeper}
            className="absolute h-px w-px opacity-0"
            keyboardType="number-pad"
            keyboardAppearance="dark"
            textContentType="none"
            autoComplete="off"
            importantForAutofill="no"
            caretHidden
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
          <Animated.View className="flex-1" style={words}>
            <ThemeProvider value={CLEAR}>
              <Stack
                screenListeners={({ route }) => ({
                  transitionEnd: ({ data }) => {
                    // `index` is empty and only sends a person on to the first screen.
                    if (data.closing || route.name === "index") return;
                    releaseSplash();
                    arrived();
                  },
                })}
                screenOptions={{
                  headerShown: false,
                  statusBarStyle: "light",
                  contentStyle: { backgroundColor: "transparent" },
                  animation: "none",
                }}
              >
                <Stack.Protected guard={step === "welcome"}>
                  <Stack.Screen name="welcome" />
                </Stack.Protected>
                <Stack.Protected guard={step === "notice"}>
                  <Stack.Screen name="notice" />
                </Stack.Protected>
                <Stack.Protected guard={step === "usage"}>
                  <Stack.Screen name="usage" />
                </Stack.Protected>
                <Stack.Protected guard={step === "sign_in"}>
                  <Stack.Screen name="sign-in" />
                  {/* The system's swipe would drag one clear screen over the other. The code step has its own. */}
                  <Stack.Screen name="code" options={{ gestureEnabled: false }} />
                </Stack.Protected>
                <Stack.Protected guard={step === "profile"}>
                  <Stack.Screen name="profile" />
                </Stack.Protected>
                <Stack.Protected guard={step === "location"}>
                  <Stack.Screen name="location" />
                </Stack.Protected>
              </Stack>
            </ThemeProvider>
          </Animated.View>
        </LeaveProvider>
      </Stage>
    </SignInFlowProvider>
  );
}
