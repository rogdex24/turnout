import { analyticsConsent, memoryKv, setAnalyticsConsent, usageAnswer } from "../api/prefs";
import { type AnalyticsClient, createTelemetry, type SentryHandle, telemetryConfig } from "./telemetry";

function harness(config: { posthogKey?: string; sentryDsn?: string } = { posthogKey: "phc_test", sentryDsn: "https://k@o.example.com/1" }) {
  const prefs = memoryKv();
  const calls: string[] = [];
  const note = (name: string) => jest.fn((...args: string[]) => void calls.push([name, ...args].join(" ")));
  const client = {
    sdk: { name: "sdk" } as never,
    on: note("on"),
    off: note("off"),
    reset: note("reset"),
    capture: jest.fn(),
    identify: note("identify"),
    setArea: note("area"),
    screen: note("screen"),
    tap: note("tap"),
  } satisfies AnalyticsClient;
  const sentry: SentryHandle = { stop: jest.fn(async () => {}), captureException: jest.fn() };
  const makeClient = jest.fn(() => client);
  const makeSentry = jest.fn(() => sentry);
  const forgetClient = jest.fn();
  const telemetry = createTelemetry({ config, prefs, makeClient, makeSentry, forgetClient });
  return { prefs, client, calls, sentry, makeClient, makeSentry, forgetClient, telemetry };
}

describe("before consent", () => {
  it("builds no client, starts no Sentry and sends nothing", () => {
    const h = harness();
    h.telemetry.start();
    h.telemetry.track("event_shared", { event_id: "abc123", draft: "plan", named: false, language: null });
    expect(h.makeClient).not.toHaveBeenCalled();
    expect(h.makeSentry).not.toHaveBeenCalled();
    expect(h.client.capture).not.toHaveBeenCalled();
  });

  it("does not take a yes given to the earlier wording, and leaves the question open", () => {
    const h = harness();
    h.prefs.set("analyticsConsent", "1");
    h.telemetry.start();
    expect(h.makeClient).not.toHaveBeenCalled();
    expect(h.makeSentry).not.toHaveBeenCalled();
    expect(usageAnswer(h.prefs)).toBeNull();
  });
});

describe("with consent", () => {
  it("starts both and sends only the typed event", () => {
    const h = harness();
    h.telemetry.setConsent(true);
    expect(analyticsConsent(h.prefs)).toBe(true);
    expect(h.makeSentry).toHaveBeenCalledTimes(1);
    expect(h.client.on).toHaveBeenCalled();
    h.telemetry.track("event_shared", { event_id: "abc123", draft: "plan", named: false, language: null });
    expect(h.client.capture).toHaveBeenCalledWith("event_shared", { event_id: "abc123", draft: "plan", named: false });
  });

  it("starts on the next launch from the saved choice", () => {
    const h = harness();
    h.telemetry.setConsent(true);
    const again = createTelemetry({
      config: { posthogKey: "k", sentryDsn: "d" },
      prefs: h.prefs,
      makeClient: h.makeClient,
      makeSentry: h.makeSentry,
      forgetClient: h.forgetClient,
    });
    again.start();
    expect(h.makeSentry).toHaveBeenCalledTimes(2);
  });

  it("holds what happens before the start, such as the tap that opened the app, and sends it once started", () => {
    const h = harness();
    setAnalyticsConsent(h.prefs, true);
    h.telemetry.identify("member-1");
    h.telemetry.track("notification_opened", { kind: "event_reminder" });
    expect(h.client.capture).not.toHaveBeenCalled();
    h.telemetry.start();
    expect(h.calls).toEqual(["on", "identify member-1"]);
    expect(h.client.capture.mock.calls).toEqual([["notification_opened", { kind: "event_reminder" }]]);
  });

  it("drops what was held when the person turns sharing off or signs out before the start", () => {
    const h = harness();
    setAnalyticsConsent(h.prefs, true);
    h.telemetry.track("notification_opened", { kind: "event_reminder" });
    h.telemetry.setConsent(false);
    h.telemetry.setConsent(true);
    expect(h.client.capture).not.toHaveBeenCalled();
  });

  it("begins a later yes with who is signed in, their area and the screen in front", () => {
    const h = harness();
    h.telemetry.identify("member-1");
    h.telemetry.setArea("kondapur");
    h.telemetry.screen("home");
    h.telemetry.screen("you");
    h.telemetry.start();
    expect(h.calls).toEqual([]);
    h.telemetry.setConsent(true);
    expect(h.calls).toEqual(["on", "identify member-1", "area kondapur", "screen you"]);
  });

  it("sends each new screen once", () => {
    const h = harness();
    h.telemetry.setConsent(true);
    for (const name of ["reels", "reels/event", "reels/event", "reels"]) h.telemetry.screen(name);
    expect(h.calls).toEqual(["on", "screen reels", "screen reels/event", "screen reels"]);
  });

  it("sends a tap by its test id, and drops one it cannot read without throwing", () => {
    const h = harness();
    const tap = { target: { __internalInstanceHandle: { memoizedProps: { testID: "book" } } } };
    h.telemetry.touch(tap);
    h.telemetry.setConsent(true);
    h.telemetry.touch(tap);
    h.telemetry.touch(null);
    h.telemetry.touch({ target: null });
    h.client.tap.mockImplementationOnce(() => {
      throw new Error("the SDK broke");
    });
    expect(() => h.telemetry.touch(tap)).not.toThrow();
    expect(h.calls).toEqual(["on", "tap book"]);
  });

  it("gives the survey pop-ups the client while sharing is on, and tells them when that changes", () => {
    const h = harness();
    const seen: unknown[] = [];
    const stop = h.telemetry.subscribe(() => seen.push(h.telemetry.sdk()));
    expect(h.telemetry.sdk()).toBeNull();
    h.telemetry.setConsent(true);
    h.telemetry.setConsent(false);
    stop();
    h.telemetry.setConsent(true);
    expect(seen).toEqual([h.client.sdk, null]);
  });

  it("drops an event that carries a location, handle or person", () => {
    const h = harness();
    h.telemetry.setConsent(true);
    h.telemetry.track("event_viewed", { event_id: "abc123", lat: 12.9 } as never);
    expect(h.client.capture).not.toHaveBeenCalled();
  });

  it("opts out and stops Sentry when the person turns sharing off", () => {
    const h = harness();
    h.telemetry.setConsent(true);
    h.telemetry.setConsent(false);
    expect(analyticsConsent(h.prefs)).toBe(false);
    expect(h.client.off).toHaveBeenCalled();
    expect(h.sentry.stop).toHaveBeenCalled();
    h.telemetry.track("event_shared", { event_id: "abc123", draft: "plan", named: false, language: null });
    expect(h.client.capture).not.toHaveBeenCalled();
  });

  it("turns the same client on again, since two would share one store", () => {
    const h = harness();
    h.telemetry.identify("member-1");
    h.telemetry.setConsent(true);
    h.telemetry.setConsent(false);
    h.telemetry.setConsent(true);
    expect(h.makeClient).toHaveBeenCalledTimes(1);
    expect(h.calls).toEqual(["on", "identify member-1", "off", "on", "identify member-1"]);
  });

  it("does not start a second Sentry when consent is set twice", () => {
    const h = harness();
    h.telemetry.setConsent(true);
    h.telemetry.setConsent(true);
    expect(h.makeSentry).toHaveBeenCalledTimes(1);
  });
});

describe("a yes while the last Sentry is still closing", () => {
  function closing() {
    const h = harness();
    let closed: () => void = () => undefined;
    jest.mocked(h.sentry.stop).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          closed = resolve;
        }),
    );
    h.telemetry.setConsent(true);
    h.telemetry.setConsent(false);
    return { ...h, close: () => closed() };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("starts the next one only once that is done, since closing would take the new one with it", async () => {
    const h = closing();
    h.telemetry.setConsent(true);
    await settle();
    expect(h.makeSentry).toHaveBeenCalledTimes(1);
    h.close();
    await settle();
    expect(h.makeSentry).toHaveBeenCalledTimes(2);
  });

  it("starts none when the person said no again meanwhile, and one for two yeses", async () => {
    const h = closing();
    h.telemetry.setConsent(true);
    h.telemetry.setConsent(false);
    h.close();
    await settle();
    expect(h.makeSentry).toHaveBeenCalledTimes(1);
    h.telemetry.setConsent(true);
    h.telemetry.setConsent(false);
    h.telemetry.setConsent(true);
    h.telemetry.setConsent(false);
    h.telemetry.setConsent(true);
    h.close();
    await settle();
    expect(h.makeSentry).toHaveBeenCalledTimes(3);
  });

  it("starts the next one when closing failed", async () => {
    const h = harness();
    h.telemetry.setConsent(true);
    jest.mocked(h.sentry.stop).mockRejectedValueOnce(new Error("bridge"));
    h.telemetry.setConsent(false);
    h.telemetry.setConsent(true);
    await settle();
    expect(h.makeSentry).toHaveBeenCalledTimes(2);
  });
});

describe("signing out", () => {
  it("stops everything, forgets the person and leaves the question open for the next one", () => {
    const h = harness();
    h.telemetry.identify("member-1");
    h.telemetry.setArea("kondapur");
    h.telemetry.setConsent(true);
    h.telemetry.signOut();
    expect(h.calls.slice(-2)).toEqual(["off", "reset"]);
    expect(h.sentry.stop).toHaveBeenCalled();
    // No answer at all, not a no: the next person has not been asked.
    expect(usageAnswer(h.prefs)).toBeNull();
    expect(h.forgetClient).not.toHaveBeenCalled();
    h.telemetry.setConsent(true);
    expect(h.calls.slice(3)).toEqual(["off", "reset", "on"]);
  });

  it("resets a client that was already turned off in this run", () => {
    const h = harness();
    h.telemetry.setConsent(true);
    h.telemetry.setConsent(false);
    h.telemetry.signOut();
    expect(h.calls).toEqual(["on", "off", "reset"]);
  });

  it("empties what an earlier run left when PostHog never started in this one", () => {
    const h = harness();
    h.telemetry.signOut();
    expect(h.forgetClient).toHaveBeenCalledTimes(1);
    expect(h.makeClient).not.toHaveBeenCalled();
  });
});

describe("without a key", () => {
  it("is a no-op even with consent", () => {
    const h = harness({});
    h.telemetry.setConsent(true);
    h.telemetry.track("event_shared", { event_id: "abc123", draft: "plan", named: false, language: null });
    expect(h.makeClient).not.toHaveBeenCalled();
    expect(h.makeSentry).not.toHaveBeenCalled();
  });

  it("starts only the part that has a key", () => {
    const h = harness({ sentryDsn: "https://k@o.example.com/1" });
    h.telemetry.setConsent(true);
    expect(h.makeSentry).toHaveBeenCalledTimes(1);
    expect(h.makeClient).not.toHaveBeenCalled();
  });
});

describe("telemetryConfig", () => {
  it("reads blank values as not set", () => {
    expect(telemetryConfig({ posthogKey: " ", sentryDsn: "", posthogHost: undefined })).toEqual({});
  });

  it("keeps trimmed values", () => {
    expect(
      telemetryConfig({ posthogKey: " phc_x ", sentryDsn: "https://k@o.example.com/1", posthogHost: "https://eu.i.posthog.com" }),
    ).toEqual({
      posthogKey: "phc_x",
      sentryDsn: "https://k@o.example.com/1",
      posthogHost: "https://eu.i.posthog.com",
    });
  });
});

describe("reportError", () => {
  it("sends a caught error to Sentry only while sharing is on", () => {
    const h = harness();
    const error = new Error("render failed");
    h.telemetry.reportError(error);
    expect(h.makeSentry).not.toHaveBeenCalled();
    h.telemetry.setConsent(true);
    h.telemetry.reportError(error);
    expect(h.sentry.captureException).toHaveBeenCalledWith(error);
    h.telemetry.setConsent(false);
    h.telemetry.reportError(error);
    expect(h.sentry.captureException).toHaveBeenCalledTimes(1);
  });
});
