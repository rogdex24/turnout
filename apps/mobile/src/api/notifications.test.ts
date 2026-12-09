import { planFixture, REVEAL_AT } from "@/model/planFixtures";
import { createApiClient } from "./client";
import { createConnectivity } from "./connectivity";
import { queryKeys } from "./keys";
import {
  foregroundBehavior,
  holdThreadPushes,
  type PushNative,
  type PushPermission,
  registerDevice,
  removeDeviceOnSignOut,
  resolveTapRoute,
  TAP_LOOKUP_MS,
} from "./notifications";
import { memoryKv, PREF_KEYS } from "./prefs";
import { clearTestClients, json, type RouteReply, routedTransport, testQueryClient } from "./testing";

afterEach(() => clearTestClients());

const TOKEN = "ExponentPushToken[abcdefghijklmnop]";

function setup(routes: Record<string, RouteReply | RouteReply[]>) {
  const net = routedTransport(routes);
  const api = createApiClient({
    origin: "http://test.local",
    session: { accessToken: async () => "tok", refreshAfterUnauthorised: async () => null, signOut: async () => undefined },
    connectivity: createConnectivity(),
    transport: net.transport,
  });
  return { net, api, prefs: memoryKv() };
}

interface FakeOptions {
  platform?: PushNative["platform"];
  permission?: PushPermission;
  afterAsk?: PushPermission;
  expoToken?: PushNative["expoToken"];
}

function fakeNative(over: FakeOptions = {}) {
  let current: PushPermission = over.permission ?? { status: "undetermined", canAskAgain: true };
  const asked = jest.fn();
  const native: PushNative = {
    platform: over.platform ?? "android",
    permission: async () => current,
    requestPermission: async () => {
      asked();
      current = over.afterAsk ?? { status: "granted", canAskAgain: true };
      return current;
    },
    expoToken: over.expoToken ?? (async () => TOKEN),
    setUpChannels: async () => undefined,
    onTap: () => () => undefined,
    setForegroundHandler: () => undefined,
    onTokenChange: () => () => undefined,
  };
  return { native, asked };
}

const granted: PushPermission = { status: "granted", canAskAgain: true };
const base = { pushEnabled: { android: true, ios: false }, userId: "member-1", mayAsk: true };

describe("registerDevice", () => {
  it("sends the token and the platform and keeps the device id", async () => {
    const { api, net, prefs } = setup({ "POST /devices": json(200, { deviceId: "dev1" }) });
    const { native } = fakeNative({ permission: granted });
    expect(await registerDevice({ api, prefs, native, ...base })).toEqual({ kind: "registered", deviceId: "dev1" });
    const [call] = net.callsTo("POST /devices");
    expect(JSON.parse((call as unknown as { body: string }).body)).toEqual({ expoPushToken: TOKEN, platform: "android" });
    expect(JSON.parse(prefs.getString(PREF_KEYS.pushDevice) ?? "")).toEqual({ userId: "member-1", token: TOKEN, deviceId: "dev1" });
  });

  it("asks once for the permission when it may, then registers", async () => {
    const { api, prefs } = setup({ "POST /devices": json(200, { deviceId: "dev1" }) });
    const { native, asked } = fakeNative();
    expect((await registerDevice({ api, prefs, native, ...base })).kind).toBe("registered");
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("does not ask before the person has a plan", async () => {
    const { api, prefs, net } = setup({});
    const { native, asked } = fakeNative();
    expect(await registerDevice({ api, prefs, native, ...base, mayAsk: false })).toEqual({ kind: "skipped", reason: "not_asked" });
    expect(asked).not.toHaveBeenCalled();
    expect(net.calls).toHaveLength(0);
  });

  it("sends nothing when the person said no, and does not ask again", async () => {
    const { api, prefs, net } = setup({});
    const { native, asked } = fakeNative({ permission: { status: "denied", canAskAgain: false } });
    expect(await registerDevice({ api, prefs, native, ...base })).toEqual({ kind: "skipped", reason: "denied" });
    expect(asked).not.toHaveBeenCalled();
    expect(net.calls).toHaveLength(0);
  });

  it("skips iOS because the server says push is off there", async () => {
    const { api, prefs, net } = setup({});
    const { native, asked } = fakeNative({ platform: "ios", permission: granted });
    expect(await registerDevice({ api, prefs, native, ...base })).toEqual({ kind: "skipped", reason: "platform_off" });
    expect(asked).not.toHaveBeenCalled();
    expect(net.calls).toHaveLength(0);
  });

  it("skips Android when the server turns it off, and when nobody is signed in", async () => {
    const { api, prefs } = setup({});
    const { native } = fakeNative({ permission: granted });
    expect((await registerDevice({ api, prefs, native, ...base, pushEnabled: { android: false, ios: false } })).kind).toBe("skipped");
    expect((await registerDevice({ api, prefs, native, ...base, userId: null })).kind).toBe("skipped");
  });

  it("skips quietly when the build has no push token", async () => {
    const { api, prefs } = setup({});
    const { native } = fakeNative({
      permission: granted,
      expoToken: async () => {
        throw new Error("no project id");
      },
    });
    expect(await registerDevice({ api, prefs, native, ...base })).toEqual({ kind: "skipped", reason: "no_token" });
  });

  it("does not send the same token twice for the same person, but does for the next person on the phone", async () => {
    const { api, prefs, net } = setup({ "POST /devices": json(200, { deviceId: "dev1" }) });
    const { native } = fakeNative({ permission: granted });
    await registerDevice({ api, prefs, native, ...base });
    expect(await registerDevice({ api, prefs, native, ...base })).toEqual({ kind: "unchanged" });
    await registerDevice({ api, prefs, native, ...base, userId: "member-2" });
    expect(net.callsTo("POST /devices")).toHaveLength(2);
  });
});

describe("removeDeviceOnSignOut", () => {
  it("deletes the device with the token the session still holds, and forgets it", async () => {
    const { api, net, prefs } = setup({ "DELETE /devices/dev1": { status: 204, text: "", retryAfter: null } });
    prefs.set(PREF_KEYS.pushDevice, JSON.stringify({ userId: "member-1", token: TOKEN, deviceId: "dev1" }));
    await removeDeviceOnSignOut(api, prefs)("last-token");
    const [call] = net.callsTo("DELETE /devices/dev1") as unknown as { headers: Record<string, string> }[];
    expect(call?.headers.authorization).toBe("Bearer last-token");
    expect(prefs.getString(PREF_KEYS.pushDevice)).toBeUndefined();
  });

  it("does nothing for a phone that never registered, and does not fail when the network is down", async () => {
    const { api, net, prefs } = setup({ "DELETE /devices/dev1": new Error("offline") });
    await removeDeviceOnSignOut(api, prefs)("t");
    expect(net.calls).toHaveLength(0);
    prefs.set(PREF_KEYS.pushDevice, JSON.stringify({ userId: "member-1", token: TOKEN, deviceId: "dev1" }));
    await expect(removeDeviceOnSignOut(api, prefs)("t")).resolves.toBeUndefined();
  });
});

const planWithGroup = (groupId: string) =>
  planFixture({ id: "p1", state: "meet_card_live", group: { id: groupId, state: "live", size: 5, revealAt: REVEAL_AT } });

/** A query client whose plan list holds plan p1 in group `groupId`, as the phone keeps it on disk. */
function cachedPlans(groupId?: string) {
  const queryClient = testQueryClient();
  if (groupId) queryClient.setQueryData(queryKeys.plansList(), { plans: [planWithGroup(groupId)] });
  return queryClient;
}

describe("resolveTapRoute", () => {
  const data = (kind: string) => ({ kind, noticeId: "n1", planId: "p1" });

  // M5: a tap walked up to five notice pages before it navigated.
  it("opens the meet card for the plan's group from the phone's own copy, with no request", async () => {
    const { api, net } = setup({});
    expect(await resolveTapRoute(api, cachedPlans("g7"), data("meet_card_live"))).toBe("/groups/g7/meet");
    expect(await resolveTapRoute(api, cachedPlans("g7"), data("morning_after"))).toBe("/groups/g7/after");
    expect(net.calls).toHaveLength(0);
  });

  it("reads the plan once when the phone has no copy of it", async () => {
    const { api, net } = setup({ "GET /plans/p1": json(200, planWithGroup("g7")) });
    expect(await resolveTapRoute(api, cachedPlans(), data("thread_message"))).toBe("/groups/g7/thread");
    expect(net.calls).toHaveLength(1);
  });

  it("does not wait long for that read: past the deadline the plan opens", async () => {
    jest.useFakeTimers();
    try {
      const { api } = setup({ "GET /plans/p1": () => new Promise(() => {}) });
      const route = resolveTapRoute(api, cachedPlans(), data("head_over"));
      await jest.advanceTimersByTimeAsync(TAP_LOOKUP_MS);
      expect(await route).toBe("/plans/p1");
    } finally {
      jest.useRealTimers();
    }
  });

  it("does not read anything for a kind that opens the plan", async () => {
    const { api, net } = setup({});
    expect(await resolveTapRoute(api, cachedPlans(), data("group_confirmed"))).toBe("/plans/p1");
    expect(net.calls).toHaveLength(0);
  });

  it("opens the plan when the group cannot be read, and Home for data that is not ours", async () => {
    const { api } = setup({ "GET /plans/p1": new Error("offline") });
    expect(await resolveTapRoute(api, cachedPlans(), data("head_over"))).toBe("/plans/p1");
    expect(await resolveTapRoute(api, cachedPlans(), { kind: "promo", noticeId: "x", planId: null })).toBe("/");
    expect(await resolveTapRoute(api, cachedPlans(), null)).toBe("/");
  });
});

describe("foregroundBehavior", () => {
  const thread = { kind: "thread_message", noticeId: "n1", planId: "p1" };

  it("shows a push while the app is open", () => {
    expect(foregroundBehavior(cachedPlans("g1"), { kind: "group_changed", noticeId: "n1", planId: "p1" }).shouldShowBanner).toBe(true);
  });

  // M5: the decision walked notice pages and could miss Expo's deadline for the handler.
  it("hides a message for the thread that is open, and shows it for any other, from the phone's own copy", () => {
    const queryClient = cachedPlans("g1");
    expect(foregroundBehavior(queryClient, thread).shouldShowBanner).toBe(true);
    const release = holdThreadPushes("g1");
    expect(foregroundBehavior(queryClient, thread).shouldShowBanner).toBe(false);
    release();
    const releaseOther = holdThreadPushes("g2");
    expect(foregroundBehavior(queryClient, thread).shouldShowBanner).toBe(true);
    releaseOther();
  });

  it("shows the push when the phone does not know the plan's group", () => {
    const release = holdThreadPushes("g1");
    expect(foregroundBehavior(cachedPlans(), thread).shouldShowBanner).toBe(true);
    release();
  });
});
