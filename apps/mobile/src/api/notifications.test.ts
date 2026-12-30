import { createApiClient } from "./client";
import { createConnectivity } from "./connectivity";
import {
  type PushNative,
  type PushPermission,
  pushPermission,
  registerDevice,
  removeDeviceOnSignOut,
  resolveTapRoute,
} from "./notifications";
import { memoryKv, PREF_KEYS } from "./prefs";
import { clearTestClients, json, type RouteReply, routedTransport } from "./testing";

afterEach(() => clearTestClients());

const TOKEN = "ExponentPushToken[abcdefghijklmnop]";

function setup(routes: Record<string, RouteReply | RouteReply[]>) {
  const net = routedTransport(routes);
  const api = createApiClient({
    origin: "http://test.local",
    session: {
      accessToken: async () => "tok",
      refreshAfterUnauthorised: async () => null,
      signOut: async () => undefined,
      endings: () => 0,
    },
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

it("reads a phone that can still be asked as not asked yet, whatever Expo calls it", () => {
  // What Android 13 and up answers before anyone has asked: Expo's status is "denied", and it can ask.
  expect(pushPermission({ granted: false, canAskAgain: true }).status).toBe("undetermined");
  expect(pushPermission({ granted: false, canAskAgain: false }).status).toBe("denied");
  expect(pushPermission({ granted: true, canAskAgain: true }).status).toBe("granted");
});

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

  it("does not ask unless the person asked for notifications", async () => {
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

describe("resolveTapRoute", () => {
  it("opens Home for every notice kind while go-together is parked, and for data that is not ours", () => {
    expect(resolveTapRoute({ kind: "meet_card_live", noticeId: "n1", planId: "p1" })).toBe("/");
    expect(resolveTapRoute({ kind: "promo", noticeId: "x", planId: null })).toBe("/");
    expect(resolveTapRoute(null)).toBe("/");
    expect(resolveTapRoute({ kind: "review_request", noticeId: "n1", planId: null, eventId: "e1" })).toBe("/event/e1/review");
  });
});
