/**
 * The real PostHog SDK behind our gate, against a local HTTP server: what goes over the wire, and that nothing does without a yes.
 * Only the phone is faked (the build number, the start link and the native recorder).
 */
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import { Linking } from "react-native";
import { type KeyValueStore, memoryKv, usageAnswer } from "../api/prefs";
import { createPostHogClient } from "./posthog";
import { type AnalyticsClient, createTelemetry, type Telemetry } from "./telemetry";

jest.mock("expo-application", () => ({
  nativeBuildVersion: "7",
  nativeApplicationVersion: "0.2.0",
  applicationId: "app.example",
  applicationName: "Turnout",
}));

const mockNative = {
  setup: jest.fn(async (..._args: unknown[]) => undefined),
  isEnabled: jest.fn(async () => true),
  startRecording: jest.fn(async () => undefined),
  stopRecording: jest.fn(async () => undefined),
  startSession: jest.fn(),
  endSession: jest.fn(),
  identify: jest.fn(async () => undefined),
  reset: jest.fn(async () => undefined),
  setOptOut: jest.fn(async (_out: boolean) => undefined),
  unregisterPushNotificationToken: jest.fn(async () => undefined),
};
jest.mock("@posthog/react-native-plugin", () => mockNative);

interface Sent {
  event: string;
  distinct_id: string;
  properties: Record<string, unknown>;
}

const MEMBER = "01jd0000000000000000000001";
const OTHER = "01jd0000000000000000000002";

/** Jest's own fetch stands in for the native one and sends nothing, so the SDK gets one that does. */
async function httpFetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string | Blob } = {}) {
  const body = typeof init.body === "object" ? Buffer.from(await init.body.arrayBuffer()) : init.body;
  return new Promise((resolve, reject) => {
    const out = request(url, { method: init.method, headers: init.headers }, (response) => {
      let text = "";
      response.on("data", (chunk) => {
        text += String(chunk);
      });
      response.on("end", () => resolve({ status: response.statusCode, text: async () => text, json: async () => JSON.parse(text) }));
    });
    out.on("error", reject);
    out.end(body);
  });
}

const realFetch = globalThis.fetch;
let server: Server;
let host: string;
/** Every request, by path, and the events of the batches among them. */
let requests: string[];
let events: Sent[];

beforeAll(async () => {
  globalThis.fetch = httpFetch as typeof fetch;
  server = createServer((incoming, response) => {
    const chunks: Buffer[] = [];
    incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
    incoming.on("end", () => {
      const path = incoming.url ?? "";
      requests.push(path);
      const raw = Buffer.concat(chunks);
      const text = (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString();
      if (path.startsWith("/batch")) events.push(...(JSON.parse(text) as { batch: Sent[] }).batch);
      response.setHeader("content-type", "application/json");
      response.end(path.startsWith("/flags") ? '{"flags":{}}' : "{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  host = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Loaded here because Jest compiles it on a first run, which can take longer than the 5 seconds a test has.
  require("posthog-react-native");
}, 60_000);
afterAll(() => {
  globalThis.fetch = realFetch;
  return new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  requests = [];
  events = [];
  jest.clearAllMocks();
  jest.spyOn(Linking, "getInitialURL").mockResolvedValue("https://turnout.example/e/abc?q=trek&lat=17.445");
});

const made: AnalyticsClient[] = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((client) => client.sdk.shutdown()));
});

/** One run of the app over the phone's stores. A second run with the same stores is a later launch. */
function launch(prefs: KeyValueStore, store: KeyValueStore): Telemetry {
  return createTelemetry({
    config: { posthogKey: "phc_test", posthogHost: host },
    prefs,
    makeClient: (key, at) => {
      const client = createPostHogClient({ key, host: at, store });
      made.push(client);
      return client;
    },
    makeSentry: () => ({ stop: async () => undefined, captureException: () => undefined }),
    forgetClient: () => store.clearAll(),
  });
}

/** Lets the SDK's own promises run and sends what it has queued, again while an event the test waits for has not arrived. */
async function flush(telemetry: Telemetry, ...expected: string[]) {
  const deadline = Date.now() + 4000;
  do {
    await new Promise((resolve) => setTimeout(resolve, 50));
    await telemetry.sdk()?.flush();
  } while (Date.now() < deadline && expected.some((name) => !events.some((e) => e.event === name)));
}

const names = () => events.map((e) => e.event);
const only = (name: string) => {
  const found = events.filter((e) => e.event === name);
  if (found.length !== 1 || !found[0]) throw new Error(`${found.length} ${name} in ${names().join(", ")}`);
  return found[0];
};
const tapOn = (testID: string) => ({ target: { __internalInstanceHandle: { memoizedProps: {}, return: { memoizedProps: { testID } } } } });

test("nothing leaves the phone before a yes, and nothing is kept", async () => {
  const store = memoryKv();
  const set = jest.spyOn(store, "set");
  const telemetry = launch(memoryKv(), store);
  telemetry.identify(MEMBER);
  telemetry.screen("home");
  telemetry.start();
  telemetry.touch(tapOn("home-search"));
  telemetry.track("event_shared", { event_id: "e1", draft: "plan", named: false, language: null });
  await flush(telemetry);
  expect(requests).toEqual([]);
  expect(set).not.toHaveBeenCalled();
  expect(mockNative.setup).not.toHaveBeenCalled();
});

test("a yes counts the install once, then the open, the person, the area, the screen and the taps", async () => {
  const prefs = memoryKv();
  const store = memoryKv();
  const telemetry = launch(prefs, store);
  telemetry.identify(MEMBER);
  telemetry.setArea("kondapur");
  telemetry.screen("home");
  telemetry.setConsent(true);
  telemetry.touch(tapOn("event-card-01jd0000000000000000000009"));
  telemetry.screen("event/[id]");
  telemetry.track("searched", { text: "trek, call +1 555-0142", results: 3, opened: true });
  await flush(telemetry, "Application Installed", "Application Opened", "$identify", "$set", "$autocapture", "searched");

  expect(names().sort()).toEqual(
    ["$autocapture", "$identify", "$screen", "$screen", "$set", "Application Installed", "Application Opened", "searched"].sort(),
  );
  expect(only("$identify")).toMatchObject({ distinct_id: MEMBER });
  // The anonymous start is joined to the member, so the install and the member are one person.
  expect(only("$identify").properties.$anon_distinct_id).toBe(only("Application Installed").distinct_id);
  expect(only("$set").properties.$set).toEqual({ area: "kondapur" });
  expect(only("Application Opened").distinct_id).toBe(MEMBER);
  expect(only("Application Opened").properties.url).toBe("https://turnout.example/e/abc");
  expect(events.filter((e) => e.event === "$screen").map((e) => e.properties.$screen_name)).toEqual(["home", "event/[id]"]);
  expect(only("$autocapture").properties).toMatchObject({
    $event_type: "touch",
    $elements: [{ tag_name: "event-card", attr__testID: "event-card" }],
    $screen_name: "home",
  });
  expect(only("$autocapture").properties).not.toHaveProperty("$touch_x");
  expect(only("searched").properties).toMatchObject({ text: "trek, call [phone]", results: 3, opened: true, $screen_name: "event/[id]" });
  for (const event of events) {
    expect(event.properties).toMatchObject({ $geoip_disable: true, $app_version: "0.2.0", $app_build: "7" });
    // The session id is a UUID and reaches PostHog whole, so the events and the recording can be put together.
    expect(event.properties.$session_id).toMatch(/^[0-9a-f-]{36}$/);
  }

  // The recording: everything hidden, no console, no request addresses, no push token.
  expect(mockNative.setup).toHaveBeenCalledTimes(1);
  expect(mockNative.setup.mock.calls[0]?.[1]).toMatchObject({ optOut: false, distinctId: MEMBER });
  expect(mockNative.setup.mock.calls[0]?.[2]).toMatchObject({
    sessionReplay: {
      enabled: true,
      sdkReplayConfig: {
        maskAllTextInputs: true,
        maskAllImages: true,
        maskAllSandboxedViews: true,
        captureLog: false,
        captureNetworkTelemetry: false,
      },
    },
    push: { capturePushNotificationSubscriptions: false, capturePushNotificationOpened: false },
    rageClick: { enabled: false },
  });

  // The next launch is the same person with no second install.
  events = [];
  const again = launch(prefs, store);
  again.start();
  again.identify(MEMBER);
  await flush(again, "Application Opened");
  expect(names()).toEqual(["Application Opened"]);
  expect(only("Application Opened").distinct_id).toBe(MEMBER);
});

test("turning it off stops everything at once, and on again goes on as the same person", async () => {
  const telemetry = launch(memoryKv(), memoryKv());
  telemetry.identify(MEMBER);
  telemetry.setConsent(true);
  await flush(telemetry, "Application Opened", "$identify");
  const sdk = telemetry.sdk();
  requests = [];
  events = [];

  telemetry.track("event_shared", { event_id: "waiting", draft: "plan", named: false, language: null });
  telemetry.setConsent(false);
  telemetry.track("event_shared", { event_id: "after", draft: "plan", named: false, language: null });
  telemetry.screen("you");
  telemetry.touch(tapOn("sign-out"));
  await new Promise((resolve) => setTimeout(resolve, 50));
  await sdk?.flush();
  expect(requests).toEqual([]);
  expect(telemetry.sdk()).toBeNull();
  expect(mockNative.stopRecording).toHaveBeenCalled();
  expect(mockNative.setOptOut).toHaveBeenLastCalledWith(true);

  telemetry.setConsent(true);
  await flush(telemetry, "$screen");
  expect(names()).toEqual(["$screen"]);
  expect(only("$screen")).toMatchObject({ distinct_id: MEMBER, properties: { $screen_name: "you" } });
  expect(mockNative.startRecording).toHaveBeenCalled();
  expect(mockNative.setOptOut).toHaveBeenLastCalledWith(false);
});

test.each([
  ["in the same run", false],
  ["in a run that never started PostHog", true],
])("a sign-out %s makes the next person a new one", async (_name, restarted) => {
  const prefs = memoryKv();
  const store = memoryKv();
  let telemetry = launch(prefs, store);
  telemetry.identify(MEMBER);
  telemetry.setConsent(true);
  await flush(telemetry, "Application Installed", "Application Opened", "$identify");
  const first = only("Application Installed").distinct_id;

  if (restarted) {
    telemetry.setConsent(false);
    await new Promise((resolve) => setTimeout(resolve, 150));
    telemetry = launch(prefs, store);
  }
  requests = [];
  events = [];
  telemetry.signOut();
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(requests).toEqual([]);
  expect(usageAnswer(prefs)).toBeNull();
  expect(store.getString(".posthog-rn.json") ?? "").not.toContain(MEMBER);

  telemetry.identify(OTHER);
  telemetry.setConsent(true);
  await flush(telemetry, "$identify");
  expect(only("$identify").distinct_id).toBe(OTHER);
  const anonymous = only("$identify").properties.$anon_distinct_id;
  expect(anonymous).not.toBe(first);
  expect(anonymous).not.toBe(MEMBER);
  expect(JSON.stringify(events)).not.toContain(MEMBER);
  // Nor is there an id left on the phone that ties the two together. PostHog's reset would keep a device id, if this version set one.
  expect(store.getString(".posthog-rn.json")).not.toContain(first);
  // With no client to ask, the wipe also forgets that the install was counted.
  if (!restarted) expect(names()).not.toContain("Application Installed");
});
