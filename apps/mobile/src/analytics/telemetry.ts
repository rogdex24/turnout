import type { PostHog } from "posthog-react-native";
import { analyticsConsent, type KeyValueStore, PREF_KEYS, setAnalyticsConsent } from "../api/prefs";
import { type EventName, type EventProps, type SafeProps, safeProps } from "./events";
import { touchedTestId } from "./touch";

/** The two keys, from the build's environment. A blank or missing value means that part is off. */
export interface TelemetryConfig {
  posthogKey?: string;
  posthogHost?: string;
  sentryDsn?: string;
}

/** What the app asks of PostHog. `posthog.ts` has the real one. */
export interface AnalyticsClient {
  /** The SDK itself, for the survey pop-ups. */
  sdk: PostHog;
  /** Starts sending and recording. */
  on(): void;
  /** Stops new events and recording at once, and drops the events waiting to go. The end of a recording already made may still be sent. */
  off(): void;
  /** Forgets the person, so the next one on this phone is new. Leaves it off. */
  reset(): void;
  capture(event: string, properties?: Record<string, string | number | boolean>): void;
  identify(memberId: string): void;
  setArea(area: string): void;
  screen(name: string): void;
  tap(testID: string): void;
}

export interface SentryHandle {
  stop(): Promise<void>;
  captureException(error: unknown): void;
}

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function telemetryConfig(raw: { posthogKey?: string; posthogHost?: string; sentryDsn?: string }): TelemetryConfig {
  const out: TelemetryConfig = {};
  const posthogKey = clean(raw.posthogKey);
  const posthogHost = clean(raw.posthogHost);
  const sentryDsn = clean(raw.sentryDsn);
  if (posthogKey) out.posthogKey = posthogKey;
  if (posthogHost) out.posthogHost = posthogHost;
  if (sentryDsn) out.sentryDsn = sentryDsn;
  return out;
}

export interface Telemetry {
  /** Starts what the saved choice allows. Called once after the first screen is up. */
  start(): void;
  /** The person's answer to sharing usage data: saves it, then starts or stops everything. */
  setConsent(on: boolean): void;
  /** Stops everything and forgets the person and their answer, so the next person on the phone is a new one and is asked. */
  signOut(): void;
  track<N extends EventName>(name: N, props: EventProps[N]): void;
  /** The signed-in member. The id only, never a phone number or a name. */
  identify(memberId: string): void;
  /** The area the phone is in, kept on the person in PostHog. */
  setArea(area: string): void;
  /** The screen now in front, as a route pattern (`event/[id]`). The one already in front is not sent twice. */
  screen(name: string): void;
  /** A tap anywhere in the app. Sends the test id under it, and never throws. */
  touch(event: unknown): void;
  /** An error the app caught itself (a route error boundary), which Sentry's global handler never sees. Sent only after consent. */
  reportError(error: unknown): void;
  /** The PostHog client while sharing is on, else null, with a way to hear it change. For the survey pop-ups. */
  sdk(): PostHog | null;
  subscribe(listener: () => void): () => void;
}

export interface TelemetryParts {
  config: TelemetryConfig;
  prefs: KeyValueStore;
  makeClient: (key: string, host?: string) => AnalyticsClient;
  makeSentry: (dsn: string) => SentryHandle;
  /** Empties what PostHog keeps on this phone, for a sign-out in a run that never made the client. */
  forgetClient: () => void;
}

/**
 * The one gate in front of Sentry and PostHog. Until the person has turned "Share usage data" on, no client is built, no SDK is
 * loaded and nothing is sent. With no key in the build it stays a no-op even after consent. Who is signed in, their area and the
 * screen in front are remembered from the start, so a yes that comes later begins with them.
 */
export function createTelemetry({ config, prefs, makeClient, makeSentry, forgetClient }: TelemetryParts): Telemetry {
  let client: AnalyticsClient | null = null;
  let live = false;
  let sentry: SentryHandle | null = null;
  /** The last Sentry while it closes. */
  let closing: Promise<void> | null = null;
  let member: string | null = null;
  let area: string | null = null;
  let screen: string | null = null;
  // What happened before `start`, such as the tap on a notification that opened the app. Null once started, or once the answer is no.
  let early: { name: EventName; props: SafeProps }[] | null = [];
  const listeners = new Set<() => void>();

  function setLive(next: boolean) {
    live = next;
    for (const listener of listeners) listener();
  }

  /** The client while its events may go. The stored choice is read each time, so a wiped phone sends nothing. */
  const sending = () => (live && analyticsConsent(prefs) ? client : null);

  /** Starts Sentry, after the one before has closed: closing ends the native part, which the two share. */
  function startSentry() {
    if (!config.sentryDsn || sentry !== null || !analyticsConsent(prefs)) return;
    if (closing === null) sentry = makeSentry(config.sentryDsn);
    else void closing.then(startSentry);
  }

  function stopSentry() {
    if (sentry === null) return;
    closing = sentry
      .stop()
      .catch(() => undefined)
      .then(() => {
        closing = null;
      });
    sentry = null;
  }

  function activate() {
    if (config.posthogKey && !live) {
      client ??= makeClient(config.posthogKey, config.posthogHost);
      client.on();
      if (member !== null) client.identify(member);
      if (area !== null) client.setArea(area);
      if (screen !== null) client.screen(screen);
      setLive(true);
    }
    startSentry();
    for (const { name, props } of early ?? []) sending()?.capture(name, props);
    early = null;
  }

  function deactivate() {
    early = null;
    if (live) client?.off();
    setLive(false);
    stopSentry();
  }

  return {
    start() {
      if (analyticsConsent(prefs)) activate();
    },
    setConsent(on) {
      setAnalyticsConsent(prefs, on);
      if (on) activate();
      else deactivate();
    },
    signOut() {
      prefs.remove(PREF_KEYS.usageConsent);
      deactivate();
      member = null;
      area = null;
      if (client === null) forgetClient();
      else client.reset();
    },
    track(name, props) {
      const safe = safeProps(name, props);
      if (safe === null) return;
      if (early !== null && analyticsConsent(prefs)) early.push({ name, props: safe });
      else sending()?.capture(name, safe);
    },
    identify(memberId) {
      member = memberId;
      sending()?.identify(memberId);
    },
    setArea(next) {
      area = next;
      sending()?.setArea(next);
    },
    screen(name) {
      if (name === screen) return;
      screen = name;
      sending()?.screen(name);
    },
    touch(event) {
      try {
        const to = sending();
        const testID = to && touchedTestId(event);
        if (testID) to.tap(testID);
      } catch {
        // A tap that cannot be counted is dropped. The app's own touch handling goes on.
      }
    },
    reportError(error) {
      if (sentry === null || !analyticsConsent(prefs)) return;
      sentry.captureException(error);
    },
    sdk: () => (live && client !== null ? client.sdk : null),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
