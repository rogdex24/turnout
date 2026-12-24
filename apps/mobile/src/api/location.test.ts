import type { ApiClient, RequestOptions } from "./client";
import {
  type Fix,
  findPlace,
  forgetPlace,
  type LocationNative,
  type LocationPermission,
  locationAllowed,
  NOTHING_SENT,
  PLACE_DEADLINE_MS,
  PLACE_MAX_AGE_MS,
  SEND_EVERY_MS,
  syncLocation,
} from "./location";
import { memoryKv, PREF_KEYS } from "./prefs";

const FIX: Fix = { lat: 17.385_044, lng: 78.486_671, accuracyM: 32.5 };
const ROUNDED = { lat: 17.385, lng: 78.487, accuracyM: 32.5 };
const NOW = Date.parse("2026-12-23T10:00:00+05:30");

function phone(over: Partial<LocationNative> & { status?: LocationPermission["status"] } = {}) {
  const { status = "granted", ...rest } = over;
  return {
    permission: jest.fn(async () => ({ status, canAskAgain: false })),
    requestPermission: jest.fn(async () => ({ status, canAskAgain: false })),
    enabled: jest.fn(async () => true),
    lastKnown: jest.fn(async (): Promise<Fix | null> => FIX),
    current: jest.fn(async (): Promise<Fix | null> => FIX),
    ...rest,
  };
}

beforeEach(forgetPlace);

describe("findPlace", () => {
  it("takes the place the phone already knows, rounded, without a new reading", async () => {
    const native = phone();
    expect(await findPlace(native, () => NOW)).toEqual(ROUNDED);
    expect(native.lastKnown).toHaveBeenCalledWith(PLACE_MAX_AGE_MS);
    expect(native.current).not.toHaveBeenCalled();
  });

  it("asks for a new reading when the phone knows none, and has no error estimate for a negative one", async () => {
    const native = phone({ lastKnown: jest.fn(async () => null), current: jest.fn(async () => ({ ...FIX, accuracyM: -1 })) });
    expect(await findPlace(native, () => NOW)).toEqual({ ...ROUNDED, accuracyM: null });
  });

  it("keeps the place in memory for a while, and forgets it when told", async () => {
    const native = phone();
    await findPlace(native, () => NOW);
    await findPlace(native, () => NOW + PLACE_MAX_AGE_MS - 1);
    expect(native.lastKnown).toHaveBeenCalledTimes(1);
    await findPlace(native, () => NOW + PLACE_MAX_AGE_MS);
    expect(native.lastKnown).toHaveBeenCalledTimes(2);
    forgetPlace();
    await findPlace(native, () => NOW + PLACE_MAX_AGE_MS);
    expect(native.lastKnown).toHaveBeenCalledTimes(3);
  });

  it("drops a lookup the person signed out during, so the next one gets a reading of their own", async () => {
    let answer: (fix: Fix) => void = () => undefined;
    const native = phone({ lastKnown: jest.fn(() => new Promise<Fix | null>((resolve) => (answer = resolve))) });
    const looking = findPlace(native, () => NOW);
    forgetPlace();
    answer(FIX);
    expect(await looking).toBeNull();
    const theirs = findPlace(native, () => NOW);
    expect(native.lastKnown).toHaveBeenCalledTimes(2);
    answer(FIX);
    expect(await theirs).toEqual(ROUNDED);
  });

  it("begins no new reading for a person who signed out while the phone looked for one it knew", async () => {
    const native = phone({
      lastKnown: jest.fn(async () => {
        forgetPlace();
        return null;
      }),
    });
    expect(await findPlace(native, () => NOW)).toBeNull();
    expect(native.current).not.toHaveBeenCalled();
  });

  it("gives up on a reading that never comes, and on one that fails", async () => {
    jest.useFakeTimers();
    try {
      const slow = findPlace(
        phone({ lastKnown: jest.fn(async () => null), current: jest.fn(() => new Promise<null>(() => {})) }),
        () => NOW,
      );
      await jest.advanceTimersByTimeAsync(PLACE_DEADLINE_MS);
      expect(await slow).toBeNull();
    } finally {
      jest.useRealTimers();
    }
    const fail = jest.fn(() => Promise.reject(new Error("no reading")));
    expect(await findPlace(phone({ lastKnown: fail, current: fail }), () => NOW)).toBeNull();
  });
});

describe("syncLocation", () => {
  function setup(native = phone(), stored: Record<string, string> = {}) {
    const prefs = memoryKv();
    for (const [key, value] of Object.entries({ [PREF_KEYS.userId]: "member-1", [PREF_KEYS.locationAnswer]: "1", ...stored })) {
      prefs.set(key, value);
    }
    const request = jest.fn(
      async (options: RequestOptions<unknown>): Promise<unknown> => (options.method === "PUT" ? { area: "abids" } : undefined),
    );
    const api = { request } as unknown as ApiClient;
    const sync = (now = NOW) => syncLocation({ api, prefs, native, now: () => now });
    const sent = () => request.mock.calls.map(([options]) => [options.method, options.path, options.body]);
    return { prefs, native, request, sync, sent };
  }

  it("sends the rounded place once an hour and answers with the area", async () => {
    const { sync, sent } = setup();
    expect(await sync()).toBe("abids");
    expect(sent()).toEqual([["PUT", "/me/location", ROUNDED]]);
    expect(await sync(NOW + SEND_EVERY_MS - 1)).toBeNull();
    expect(sent()).toHaveLength(1);
    expect(await sync(NOW + SEND_EVERY_MS)).toBe("abids");
    expect(sent()).toHaveLength(2);
  });

  it("tries again at the next chance when a send failed", async () => {
    const { sync, sent, request } = setup();
    request.mockRejectedValueOnce(new Error("offline"));
    await expect(sync()).rejects.toThrow("offline");
    expect(await sync(NOW + 1)).toBe("abids");
    expect(sent()).toHaveLength(2);
  });

  it("never asks the person, and sends nothing when no place is found", async () => {
    const native = phone({ lastKnown: jest.fn(async () => null), current: jest.fn(async () => null) });
    const { sync, sent } = setup(native);
    expect(await sync()).toBeNull();
    expect(sent()).toEqual([]);
    expect(native.requestPermission).not.toHaveBeenCalled();
  });

  it.each([
    ["the permission is gone", phone({ status: "denied" }), true],
    ["the phone's location is off", phone({ enabled: jest.fn(async () => false) }), true],
    ["this person was not asked yet, though the phone still allows it from the one before", phone(), null],
    ["this person said no, though the phone still allows it from the one before", phone(), false],
  ])("has the server forget the place, once, when %s", async (_name, native, answer) => {
    const { sync, sent, prefs } = setup(native, { [PREF_KEYS.locationSent]: String(NOW - 1) });
    if (answer === null) prefs.remove(PREF_KEYS.locationAnswer);
    if (answer === false) prefs.set(PREF_KEYS.locationAnswer, "0");
    expect(await sync()).toBeNull();
    expect(await sync()).toBeNull();
    expect(sent()).toEqual([["DELETE", "/me/location", undefined]]);
    expect(prefs.getString(PREF_KEYS.locationSent)).toBe(NOTHING_SENT);
    expect(native.lastKnown).not.toHaveBeenCalled();
  });

  it("does the same on a phone that does not know what the server holds", async () => {
    const { sync, sent } = setup(phone({ status: "undetermined" }));
    await sync();
    expect(sent()).toEqual([["DELETE", "/me/location", undefined]]);
  });

  it("sends at once after a yes that follows a no", async () => {
    const { sync, sent } = setup(phone(), { [PREF_KEYS.locationSent]: NOTHING_SENT });
    expect(await sync()).toBe("abids");
    expect(sent()).toHaveLength(1);
  });

  it("has the server forget the place after a yes whose send got no answer, since the server may hold it", async () => {
    const native = phone();
    const { sync, sent, request, prefs } = setup(native, { [PREF_KEYS.locationSent]: NOTHING_SENT });
    request.mockRejectedValueOnce(new Error("no answer"));
    await expect(sync()).rejects.toThrow("no answer");
    jest.mocked(native.permission).mockResolvedValue({ status: "denied", canAskAgain: false });
    request.mockRejectedValueOnce(new Error("no answer"));
    await expect(sync()).rejects.toThrow("no answer");
    // The no was not answered either, so it is not known yet that the server holds nothing.
    expect(prefs.getString(PREF_KEYS.locationSent)).toBeUndefined();
    await sync();
    await sync();
    expect(sent().map(([method]) => method)).toEqual(["PUT", "DELETE", "DELETE"]);
    expect(prefs.getString(PREF_KEYS.locationSent)).toBe(NOTHING_SENT);
  });

  it("does nothing with nobody signed in", async () => {
    const { sync, sent, prefs } = setup();
    prefs.remove(PREF_KEYS.userId);
    expect(await sync()).toBeNull();
    expect(sent()).toEqual([]);
  });

  it.each([
    ["the permission is read and allowed", "enabled", true],
    ["the permission is read and refused", "enabled", false],
    ["the phone looks for the place", "lastKnown", true],
  ] as const)("sends nothing under the next person when the member signs out while %s", async (_name, during, allowed) => {
    const native = phone();
    const { sync, sent, prefs } = setup(native, { [PREF_KEYS.locationSent]: String(NOW - SEND_EVERY_MS) });
    const next = () => {
      prefs.clearAll();
      prefs.set(PREF_KEYS.userId, "member-2");
    };
    jest.mocked(native.enabled).mockImplementation(async () => {
      if (during === "enabled") next();
      return allowed;
    });
    jest.mocked(native.lastKnown).mockImplementation(async () => {
      if (during === "lastKnown") next();
      return FIX;
    });
    expect(await sync()).toBeNull();
    expect(sent()).toEqual([]);
    expect(native.lastKnown).toHaveBeenCalledTimes(during === "lastKnown" ? 1 : 0);
    expect(prefs.getString(PREF_KEYS.locationSent)).toBeUndefined();
  });

  it("sends no place when the yes or the permission is taken back while the phone looks for it", async () => {
    for (const end of ["permission", "answer"] as const) {
      forgetPlace();
      const native = phone();
      const { sync, sent, prefs } = setup(native);
      jest.mocked(native.lastKnown).mockImplementationOnce(async () => {
        if (end === "permission") jest.mocked(native.permission).mockResolvedValue({ status: "denied", canAskAgain: false });
        else prefs.set(PREF_KEYS.locationAnswer, "0");
        return FIX;
      });
      expect(await sync()).toBeNull();
      expect(sent()).toEqual([]);
      // The next try has the server forget what it may hold.
      await sync();
      expect(sent().map(([method]) => method)).toEqual(["DELETE"]);
    }
  });

  it("reads the permission last, so that nothing is waited for after it", async () => {
    const native = phone({
      enabled: jest.fn(async () => {
        jest.mocked(native.permission).mockResolvedValue({ status: "denied", canAskAgain: false });
        return true;
      }),
    });
    expect(await locationAllowed(setup(native).prefs, native)).toBe(false);
  });

  it("has the client ask again once it has a token, since a refresh of the token can take long", async () => {
    const { sync, request, prefs } = setup();
    await sync();
    const options = request.mock.calls[0]?.[0];
    expect(await options?.maySend?.()).toBe(true);
    prefs.set(PREF_KEYS.locationAnswer, "0");
    expect(await options?.maySend?.()).toBe(false);
  });

  it("writes and answers nothing for the next person when the member signs out while a send is on its way", async () => {
    const { sync, prefs, request } = setup();
    request.mockImplementationOnce(async () => {
      prefs.clearAll();
      prefs.set(PREF_KEYS.userId, "member-2");
      return { area: "abids" };
    });
    expect(await sync()).toBeNull();
    expect(prefs.getString(PREF_KEYS.locationSent)).toBeUndefined();
  });
});
