import { act, render, waitFor } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import { type Fix, forgetPlace, type LocationPermission } from "@/api/location";
import { PREF_KEYS } from "@/api/prefs";
import { clearTestClients, json, tokenPairBody } from "@/api/testing";
import { AppProviders } from "./AppProviders";
import { askForLocation, findNearMe, findNearMeAgain, shareLocation, useLocationSharing } from "./location";
import { createTestApp, meFixture } from "./testing";

const mockTrack = jest.fn();
const mockSetArea = jest.fn();
jest.mock("@/analytics", () => ({ telemetry: () => ({ start: () => undefined, track: mockTrack, setArea: mockSetArea }) }));

const FIX: Fix = { lat: 17.385_044, lng: 78.486_671, accuracyM: 20 };
const granted: LocationPermission = { status: "granted", canAskAgain: true };
const unasked: LocationPermission = { status: "undetermined", canAskAgain: true };

function phone(before: LocationPermission, after = before) {
  let now = before;
  return {
    permission: jest.fn(async () => now),
    requestPermission: jest.fn(async () => {
      now = after;
      return after;
    }),
    enabled: jest.fn(async () => true),
    lastKnown: jest.fn(async (): Promise<Fix | null> => FIX),
    current: jest.fn(async (): Promise<Fix | null> => null),
  };
}

const app = (unanswered = true) =>
  createTestApp({
    me: meFixture(),
    unanswered,
    routes: { "PUT /me/location": json(200, { area: "abids" }), "POST /auth/sign-out": { status: 204, text: "", retryAfter: null } },
  });

beforeEach(() => {
  forgetPlace();
  mockTrack.mockClear();
  mockSetArea.mockClear();
});
afterEach(clearTestClients);

describe("askForLocation", () => {
  it("asks the phone's question once and counts the answer", async () => {
    const { deps } = await app();
    expect(await askForLocation(deps, phone(unasked, granted))).toBe("granted");
    expect(await askForLocation(deps, phone(unasked, { status: "denied", canAskAgain: false }))).toBe("refused");
    expect(mockTrack.mock.calls).toEqual([
      ["location_answered", { allowed: true }],
      ["location_answered", { allowed: false }],
    ]);
  });

  it("asks nothing when the phone already allows it, or will not ask again", async () => {
    const { deps } = await app();
    for (const [permission, expected] of [
      [granted, "granted"],
      [{ status: "denied", canAskAgain: false }, "blocked"],
    ] as const) {
      const native = phone(permission);
      expect(await askForLocation(deps, native)).toBe(expected);
      expect(native.requestPermission).not.toHaveBeenCalled();
    }
    expect(mockTrack).not.toHaveBeenCalled();
  });

  it("takes two taps at once for one yes", async () => {
    const { deps } = await app();
    const native = phone(unasked, granted);
    expect(await Promise.all([askForLocation(deps, native), askForLocation(deps, native)])).toEqual(["granted", "granted"]);
  });

  it("counts as asked even when the phone's question fails, and only once it has closed", async () => {
    const { deps } = await app();
    const native = phone(unasked);
    native.requestPermission.mockImplementation(async () => {
      expect(deps.localFlags.getSnapshot().locationAsked).toBe(false);
      throw new Error("no dialog");
    });
    await expect(askForLocation(deps, native)).rejects.toThrow("no dialog");
    expect(deps.localFlags.getSnapshot().locationAsked).toBe(true);
  });
});

describe("findNearMe", () => {
  it("gives the rounded place and tells the server", async () => {
    const { deps, transport } = await app();
    expect(await findNearMe(deps, phone(unasked, granted))).toEqual({
      kind: "found",
      near: { lat: 17.385, lng: 78.487, exact: true },
    });
    await waitFor(() => expect(mockSetArea).toHaveBeenCalledWith("abids"));
    expect(transport.callsTo("PUT /me/location")).toHaveLength(1);
  });

  it("is a yes from a person who said no to our own question", async () => {
    const { deps, prefs } = await app();
    deps.localFlags.answerLocation(false);
    expect(await findNearMeAgain(deps, phone(granted))).toEqual({ kind: "blocked" });
    expect(await findNearMe(deps, phone(granted))).toMatchObject({ kind: "found" });
    expect(prefs.getString(PREF_KEYS.locationAnswer)).toBe("1");
    expect(await findNearMeAgain(deps, phone(granted))).toMatchObject({ kind: "found" });
  });

  it("gives no place when the permission is taken back while the phone looks for it", async () => {
    const { deps, transport } = await app();
    const native = phone(granted);
    const revoked = async () => {
      native.permission.mockResolvedValue({ status: "denied", canAskAgain: false });
      return FIX;
    };
    native.lastKnown.mockImplementationOnce(revoked);
    // Not "blocked", which opens the phone's settings: that is where they have just been.
    expect(await findNearMe(deps, native)).toEqual({ kind: "not_found" });
    forgetPlace();
    native.permission.mockResolvedValue(granted);
    native.lastKnown.mockImplementationOnce(revoked);
    expect(await findNearMeAgain(deps, native)).toEqual({ kind: "blocked" });
    expect(transport.callsTo("PUT /me/location")).toHaveLength(0);
  });

  it("says why there is no place", async () => {
    const { deps } = await app();
    const off = phone(granted);
    off.enabled.mockResolvedValue(false);
    expect(await findNearMe(deps, off)).toEqual({ kind: "off" });
    const lost = phone(granted);
    lost.lastKnown.mockResolvedValue(null);
    expect(await findNearMe(deps, lost)).toEqual({ kind: "not_found" });
    const broken = phone(granted);
    broken.permission.mockRejectedValue(new Error("no service"));
    expect(await findNearMe(deps, broken)).toEqual({ kind: "not_found" });
    expect(await findNearMe(deps, phone({ status: "denied", canAskAgain: false }))).toEqual({ kind: "blocked" });
  });
});

describe("two people on one phone", () => {
  const next = async ({ deps }: Awaited<ReturnType<typeof app>>) => {
    await deps.session.signOut();
    await deps.session.signIn(tokenPairBody("member-2", "next", 15 * 60_000, Date.now()));
  };

  it("sends and keeps no place that was being looked up when the first one signed out", async () => {
    const made = await app(false);
    const native = phone(granted);
    native.lastKnown.mockImplementationOnce(async () => {
      await next(made);
      return FIX;
    });
    await shareLocation(made.deps, native);
    expect(made.transport.callsTo("PUT /me/location")).toHaveLength(0);
    expect(mockSetArea).not.toHaveBeenCalled();
    made.deps.localFlags.answerLocation(true);
    await findNearMeAgain(made.deps, native);
    expect(native.lastKnown).toHaveBeenCalledTimes(2);
  });

  it("does not take the first one's answer to the phone's question for the next one, nor look up a place for them", async () => {
    const made = await app();
    const native = phone(unasked, granted);
    native.requestPermission.mockImplementationOnce(async () => {
      await next(made);
      return granted;
    });
    expect(await findNearMe(made.deps, native)).toEqual({ kind: "not_found" });
    expect(native.lastKnown).not.toHaveBeenCalled();
    expect(made.prefs.getString(PREF_KEYS.locationAnswer)).toBeUndefined();
  });

  it("does not bring up the phone's question for the next one, nor count one, when the first one's permission was being read", async () => {
    const made = await app();
    const native = phone(unasked, granted);
    native.permission.mockImplementationOnce(async () => {
      await next(made);
      return unasked;
    });
    expect(await askForLocation(made.deps, native)).toBe("refused");
    expect(native.requestPermission).not.toHaveBeenCalled();
    expect(mockTrack).not.toHaveBeenCalled();
    expect(made.prefs.getString(PREF_KEYS.locationAnswer)).toBeUndefined();
  });

  it("does not take the first one's tap on Near me for the next one's yes", async () => {
    const made = await app();
    const native = phone(granted);
    native.enabled.mockImplementationOnce(async () => {
      await next(made);
      return true;
    });
    expect(await findNearMe(made.deps, native)).toEqual({ kind: "not_found" });
    expect(made.prefs.getString(PREF_KEYS.locationAnswer)).toBeUndefined();
  });

  it("looks up no place for the next one when the first one's permission was being read", async () => {
    const made = await app(false);
    const native = phone(granted);
    native.enabled.mockImplementationOnce(async () => {
      await next(made);
      return true;
    });
    expect(await findNearMeAgain(made.deps, native)).toEqual({ kind: "blocked" });
    expect(native.lastKnown).not.toHaveBeenCalled();
  });
});

describe("useLocationSharing", () => {
  it("shares when the app opens and on each return, never asks, and stays silent on a failure", async () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      listeners.push(listener as (state: AppStateStatus) => void);
      return { remove: () => undefined };
    });
    const made = await app(false);
    made.transport.set("PUT /me/location", [json(500, {}), json(200, { area: "abids" })]);
    const native = phone(granted);
    function Probe() {
      useLocationSharing(native);
      return null;
    }
    await render(
      <AppProviders deps={made.deps}>
        <Probe />
      </AppProviders>,
    );
    const sent = () => made.transport.callsTo("PUT /me/location").length;
    await waitFor(() => expect(sent()).toBe(1));
    expect(mockSetArea).not.toHaveBeenCalled();
    await act(async () => {
      for (const listener of listeners) listener("background");
      for (const listener of listeners) listener("active");
    });
    await waitFor(() => expect(mockSetArea).toHaveBeenCalledWith("abids"));
    expect(sent()).toBe(2);
    expect(native.requestPermission).not.toHaveBeenCalled();
  });
});
