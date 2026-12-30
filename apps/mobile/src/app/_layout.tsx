// Board: B16.1
import "../global.css";
import { useQuery } from "@tanstack/react-query";
import * as Application from "expo-application";
import { DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { type ReactNode, useEffect, useState } from "react";
import { Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { configQuery } from "@/api/config";
import { linkIsHeld } from "@/api/pendingLink";
import { nativePush } from "@/api/pushNative";
import { configuredVariant } from "@/api/variant";
import { settings } from "@/copy/settings";
import { isApiError } from "@/model/apiError";
import { storeLink, updateRequired } from "@/model/appVersion";
import type { OnboardingStep } from "@/model/gates";
import { grievanceNotSet } from "@/model/grievance";
import { AppProviders, useDeps } from "@/providers/AppProviders";
import { useApi, useGate, useMe, useSessionState } from "@/providers/hooks";
import { isLanding } from "@/providers/landing";
import { holdSplash, releaseSplash } from "@/providers/splash";
import { StepContext } from "@/providers/step";
import { TelemetryRoot } from "@/providers/TelemetryRoot";
import { useBoot } from "@/providers/useBoot";
import { useLinkGate } from "@/providers/useHeldLink";
import { useLeaveReminders } from "@/providers/useLeaveReminders";
import { Opening } from "@/screens/boot/Opening";
import { StartFailed } from "@/screens/boot/StartFailed";
import { UpdateRequired } from "@/screens/boot/UpdateRequired";
import { type Arrival, WelcomeIn } from "@/screens/boot/WelcomeIn";
import { useColors } from "@/ui/theme";

holdSplash();

// A screen that throws while drawing shows a retry and a way Home instead of a blank app.
export { RouteError as ErrorBoundary } from "@/screens/boot/RouteError";

export default function RootLayout() {
  const { boot, retry } = useBoot();
  return (
    <GestureHandlerRootView className="flex-1 bg-bg">
      <StatusBar style="auto" />
      {boot.state === "ready" ? (
        <AppProviders deps={boot.deps}>
          <TelemetryRoot>
            <ReleaseCheck>
              <Routes />
            </ReleaseCheck>
          </TelemetryRoot>
        </AppProviders>
      ) : boot.state === "failed" ? (
        <BootFailed onRetry={retry} />
      ) : null}
    </GestureHandlerRootView>
  );
}

function BootFailed({ onRetry }: { onRetry: () => void }) {
  useEffect(releaseSplash, []);
  return <StartFailed onRetry={onRetry} />;
}

/**
 * The production build does not start while the server's grievance officer is a placeholder, or while this build is older than the
 * server's `minAppVersion`. A config that cannot be read (offline, a server error) never blocks: each check stops only on details that
 * were read. Other variants skip both, so a staging server's minimum never locks out a development or test build.
 */
function ReleaseCheck({ children }: { children: ReactNode }) {
  const variant = configuredVariant();
  return variant === "production" ? (
    <VersionGate>
      <GrievanceGate>{children}</GrievanceGate>
    </VersionGate>
  ) : (
    children
  );
}

function VersionGate({ children }: { children: ReactNode }) {
  const api = useApi();
  const config = useQuery(configQuery(api));
  const blocked = updateRequired(Application.nativeApplicationVersion, config.data?.minAppVersion);
  useEffect(() => {
    if (blocked) releaseSplash();
  }, [blocked]);
  if (blocked) return <UpdateRequired storeUrl={storeLink(Platform.OS, Application.applicationId)} />;
  return children;
}

function GrievanceGate({ children }: { children: ReactNode }) {
  const api = useApi();
  const config = useQuery(configQuery(api));
  const blocked = config.data !== undefined && grievanceNotSet(config.data.grievance);
  useEffect(() => {
    if (blocked) releaseSplash();
  }, [blocked]);
  if (blocked) return <StartFailed message={settings.grievance.startFailed} onRetry={() => void config.refetch()} />;
  return children;
}

function MeFailed() {
  const me = useMe();
  const { connectivity } = useDeps();
  const reason = me.error ?? me.failureReason;
  // No reason yet means the network paused the query before it could fail: that is offline, not a broken server.
  const kind = reason == null || (isApiError(reason) && reason.kind === "offline") ? "offline" : "server";
  return (
    <StartFailed
      kind={kind}
      onRetry={() => {
        // A person pressing the button wants the network tried, even though the last attempt marked it down.
        connectivity.report(true);
        void me.refetch();
      }}
    />
  );
}

/**
 * The route tree: `(onboarding)` until the account is ready, `(app)` after. While the session, the disk cache or `/me` is still
 * answering, the splash stays up (or the last screen stays, between sign-in and the first `/me`), so nothing shows and is then
 * replaced. A person who is not allowed on a route is moved to the first one they may use.
 */
function Routes() {
  const colors = useColors();
  const gate = useGate();
  const me = useMe().data;
  const [held, setHeld] = useState<OnboardingStep | null>(null);
  /** The last step of signing in this person took in this run, kept over the questions that follow it. */
  const [cameFrom, setCameFrom] = useState<"sign_in" | "profile" | null>(null);
  const [arrival, setArrival] = useState<Arrival | null>(null);
  if (gate.kind === "ready" && gate.step !== held) {
    setHeld(gate.step);
    // Signing in just ended on Home, with or without a question on the way: the card flies in first, unless a page is on its way over Home.
    const last = held === "sign_in" || held === "profile" ? held : cameFrom;
    setCameFrom(gate.step === "done" ? null : last);
    const name = me?.profile.firstName?.trim();
    if (gate.step !== "done") setArrival(null);
    else if (last && name && !linkIsHeld() && !isLanding()) setArrival({ name, back: last === "sign_in" });
  }
  const step = gate.kind === "ready" ? gate.step : held;
  const { userId } = useSessionState();
  useLinkGate(step, userId);
  useLeaveReminders(nativePush);

  useEffect(() => {
    // The onboarding lets it go itself, once its first screen is up.
    if (gate.kind === "error" || (step === "done" && !isLanding())) releaseSplash();
  }, [step, gate.kind]);

  // Someone who arrives signed in gets the opening onto Home. A person signing in gets `WelcomeIn` instead, and a tapped
  // notification goes straight to its page. Decided once, on the first answer.
  const [opening, setOpening] = useState<boolean | null>(null);
  if (opening === null && step !== null) setOpening(step === "done" && !isLanding());

  if (gate.kind === "error") return <MeFailed />;
  if (step === null) return null;
  // The onboarding takes over from the dark splash in one frame, so its ground is the stage and nothing slides. Coming in fades.
  const ground = step === "done" ? colors.bg : colors.stage;
  const animation = step === "done" ? "fade" : "none";
  return (
    <StepContext value={step}>
      <ThemeProvider value={{ ...DefaultTheme, colors: { ...DefaultTheme.colors, background: ground } }}>
        <Stack screenOptions={{ headerShown: false, animation, contentStyle: { backgroundColor: ground } }}>
          <Stack.Protected guard={step !== "done"}>
            <Stack.Screen name="(onboarding)" />
          </Stack.Protected>
          <Stack.Protected guard={step === "done"}>
            <Stack.Screen name="(app)" />
          </Stack.Protected>
        </Stack>
      </ThemeProvider>
      {opening ? <Opening /> : null}
      {arrival ? <WelcomeIn {...arrival} onDone={() => setArrival(null)} /> : null}
    </StepContext>
  );
}
