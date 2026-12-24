import { useSegments } from "expo-router";
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { View } from "react-native";
import { telemetry } from "../analytics";
import { screenName } from "../analytics/screenName";
import { isTap, type TouchPoint } from "../analytics/touch";
import { type OnboardingStep, stepFinished } from "../model/gates";
import { useDeps } from "./AppProviders";
import { useGate, useSessionState } from "./hooks";

/**
 * Tells telemetry who is signed in, which screen is in front, which onboarding step was finished and what was tapped. PostHog's own provider would do this only by
 * wrapping the app, and a change of consent would then mount the whole app again; this is the same tree with and without it.
 */
export function TelemetryRoot({ children }: { children: ReactNode }) {
  const sender = telemetry(useDeps().prefs);
  const { userId } = useSessionState();
  const gate = useGate();
  const segments = useSegments();
  // The router starts on Home whoever opens the app, and leaves it a moment later when onboarding is not done: that Home was never seen.
  const settled = gate.kind === "ready" && (gate.step === "done" || segments[0] !== "(app)");
  const screen = settled ? screenName(segments) : null;

  useEffect(() => {
    if (userId !== null) sender.identify(userId);
  }, [sender, userId]);
  useEffect(() => {
    if (screen !== null) sender.screen(screen);
  }, [sender, screen]);

  const step = gate.kind === "ready" ? gate.step : null;
  const lastStep = useRef<OnboardingStep | null>(null);
  useEffect(() => {
    if (step === null) return;
    const finished = stepFinished(lastStep.current, step);
    lastStep.current = step;
    if (finished !== null) sender.track("onboarding_step_done", { step: finished });
  }, [sender, step]);

  const touchedAt = useRef<TouchPoint | null>(null);
  return (
    <>
      <View
        className="flex-1"
        onTouchStartCapture={({ nativeEvent }) => {
          touchedAt.current = { pageX: nativeEvent.pageX, pageY: nativeEvent.pageY };
        }}
        onTouchEndCapture={(event) => {
          if (isTap(touchedAt.current, event.nativeEvent)) sender.touch(event);
        }}
      >
        {children}
      </View>
      <Surveys />
    </>
  );
}

/** Survey pop-ups made in PostHog, with no release of the app. They come up in their own window over whatever is open. */
function Surveys() {
  const sender = telemetry(useDeps().prefs);
  const client = useSyncExternalStore(sender.subscribe, sender.sdk);
  if (client === null) return null;
  const { PostHogSurveyProvider } = require("posthog-react-native") as typeof import("posthog-react-native");
  return <PostHogSurveyProvider client={client}>{null}</PostHogSurveyProvider>;
}
