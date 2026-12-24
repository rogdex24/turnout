import { act, render, waitFor } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import { type Fix, forgetPlace, type LocationPermission } from "@/api/location";
import { clearTestClients, json } from "@/api/testing";
import { AppProviders } from "./AppProviders";
import { askForLocation, findNearMe, useLocationSharing } from "./location";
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
  createTestApp({ me: meFixture(), unanswered, routes: { "PUT /me/location": json(200, { area: "abids" }) } });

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
