import { waitFor } from "@testing-library/react-native";
import { isApiError } from "../model/apiError";
import { myReviewFixture } from "../model/reviewFixtures";
import { createTestApp, meFixture } from "../providers/testing";
import type { RawResponse } from "./client";
import { fetchMe } from "./me";
import { CACHE_STORE_KEY } from "./persister";
import { memoryKv, PREF_KEYS } from "./prefs";
import { writeReview } from "./reviews";
import { SECRET_KEYS } from "./secureStorage";
import { createLocalWipe, endAfterDeletion } from "./signOut";
import { clearTestClients, json, tokenPairBody } from "./testing";

afterEach(clearTestClients);

/** Lets the background calls after a sign-out run to their end. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function parts() {
  const prefs = memoryKv();
  prefs.set(PREF_KEYS.welcomeSeen, "1");
  prefs.set(PREF_KEYS.acceptedNotice, "2026-12-09");
  prefs.set(PREF_KEYS.usageConsent, "1");
  prefs.set("confirmedPlayed:plan-1", "1");
  const order: string[] = [];
  const queryClient = { clear: () => order.push("query cache") };
  const persister = { removeClient: () => void order.push("disk cache") };
  const flags = { refresh: jest.fn() };
  const stats = { clear: () => order.push("unsent counts") };
  const clearImages = jest.fn(async () => void order.push("images"));
  const clearPickedFiles = jest.fn(async () => void order.push("picked files"));
  const clearNotifications = jest.fn(async () => void order.push("notifications"));
  const stopTelemetry = jest.fn(() => void order.push("telemetry"));
  const wipe = createLocalWipe({
    prefs,
    queryClient,
    persister,
    flags,
    stats,
    clearImages,
    clearPickedFiles,
    clearNotifications,
    stopTelemetry,
  } as never);
  return { prefs, order, flags, wipe, clearImages, clearPickedFiles, clearNotifications, persister, stopTelemetry };
}

describe("the local wipe", () => {
  it("empties the caches, the small facts, the images, the picked files, the notifications and the usage-data choice, and keeps the welcome cards seen", async () => {
    const { prefs, order, flags, wipe } = parts();
    await wipe.run();
    expect(order).toEqual(["telemetry", "unsent counts", "query cache", "disk cache", "images", "picked files", "notifications"]);
    expect(prefs.getString(PREF_KEYS.acceptedNotice)).toBeUndefined();
    expect(prefs.getString(PREF_KEYS.usageConsent)).toBeUndefined();
    expect(prefs.getString("confirmedPlayed:plan-1")).toBeUndefined();
    expect(prefs.getString(PREF_KEYS.welcomeSeen)).toBe("1");
    expect(flags.refresh).toHaveBeenCalledTimes(1);
  });

  it("forgets the welcome cards once when asked, then goes back to keeping them", async () => {
    const { prefs, wipe } = parts();
    wipe.forgetWelcomeToo();
    await wipe.run();
    expect(prefs.getString(PREF_KEYS.welcomeSeen)).toBeUndefined();
    prefs.set(PREF_KEYS.welcomeSeen, "1");
    await wipe.run();
    expect(prefs.getString(PREF_KEYS.welcomeSeen)).toBe("1");
  });

  it("runs every step even when one fails, then reports the first failure", async () => {
    const { wipe, clearImages, clearPickedFiles, clearNotifications, persister, prefs } = parts();
    persister.removeClient = () => {
      throw new Error("disk");
    };
    clearImages.mockRejectedValueOnce(new Error("images"));
    await expect(wipe.run()).rejects.toThrow("disk");
    expect(clearPickedFiles).toHaveBeenCalledTimes(1);
    expect(clearNotifications).toHaveBeenCalledTimes(1);
    expect(prefs.getString(PREF_KEYS.acceptedNotice)).toBeUndefined();
  });
});

describe("through the app wiring", () => {
  it("sign out wipes this phone, then removes the device and ends the session on the server", async () => {
    const clearImages = jest.fn(async () => {});
    const clearPickedFiles = jest.fn(async () => {});
    const clearNotifications = jest.fn(async () => {});
    const stopTelemetry = jest.fn();
    const app = await createTestApp({
      me: meFixture(),
      welcomeSeen: true,
      acceptedNotice: "2026-12-09",
      routes: { "POST /auth/sign-out": { status: 204, text: "", retryAfter: null } },
      clearImages,
      clearPickedFiles,
      clearNotifications,
      stopTelemetry,
    });
    await fetchMe(app.deps.api);
    app.queryClient.setQueryData(["me"], meFixture());
    await app.deps.session.signOut();
    await settle();
    expect(app.transport.callsTo("POST /auth/sign-out")).toHaveLength(1);
    expect(app.queryClient.getQueryData(["me"])).toBeUndefined();
    expect(await app.secure.get(SECRET_KEYS.refreshToken)).toBeNull();
    expect(app.prefs.getString(PREF_KEYS.userId)).toBeUndefined();
    expect(app.prefs.getString(PREF_KEYS.welcomeSeen)).toBe("1");
    expect(app.deps.localFlags.getSnapshot()).toEqual({
      welcomeSeen: true,
      acceptedNotice: null,
      // The next person on this phone is asked both questions again.
      usageAnswer: null,
      locationAsked: false,
    });
    expect(clearImages).toHaveBeenCalledTimes(1);
    expect(clearPickedFiles).toHaveBeenCalledTimes(1);
    expect(clearNotifications).toHaveBeenCalledTimes(1);
    expect(stopTelemetry).toHaveBeenCalledTimes(1);
  });

  it("sign out drops the counts not sent yet, also those a send in the air could not deliver", async () => {
    let fail: (error: Error) => void = () => undefined;
    const lost = new Promise<Error>((resolve) => {
      fail = resolve;
    });
    const app = await createTestApp({
      me: meFixture(),
      routes: { "POST /stats": () => lost, "POST /auth/sign-out": { status: 204, text: "", retryAfter: null } },
    });
    await fetchMe(app.deps.api);
    app.deps.stats.view("event", "ev-1", "home");
    const sent = app.deps.stats.flush();
    await settle();
    app.deps.stats.view("event", "ev-2", "home");
    await app.deps.session.signOut();
    // A screen still up while the person signs out counts nothing for the next one either.
    app.deps.stats.view("event", "ev-3", "home");
    fail(new TypeError("Network request failed"));
    await sent;
    await app.deps.stats.flush();
    expect(app.transport.callsTo("POST /stats")).toHaveLength(1);
  });

  it("a refresh the server refuses wipes the phone and signs out, with no sign-out call", async () => {
    const wiped = {
      images: jest.fn(async () => {}),
      files: jest.fn(async () => {}),
      notices: jest.fn(async () => {}),
      telemetry: jest.fn(),
    };
    const app = await createTestApp({
      me: meFixture(),
      welcomeSeen: true,
      acceptedNotice: "2026-12-09",
      routes: { "POST /auth/refresh": json(401, { error: "invalid_refresh_token" }) },
      clearImages: wiped.images,
      clearPickedFiles: wiped.files,
      clearNotifications: wiped.notices,
      stopTelemetry: wiped.telemetry,
    });
    app.queryClient.setQueryData(["me"], meFixture());
    app.cacheStore.set(CACHE_STORE_KEY, "{}");
    app.prefs.set("confirmedPlayed:plan-1", "1");
    await expect(fetchMe(app.deps.api)).rejects.toBeDefined();
    expect(app.deps.session.getState()).toEqual({ status: "signed_out", userId: null });
    expect(await app.secure.get(SECRET_KEYS.refreshToken)).toBeNull();
    expect(app.prefs.getString(PREF_KEYS.userId)).toBeUndefined();
    expect(app.prefs.getString(PREF_KEYS.acceptedNotice)).toBeUndefined();
    expect(app.prefs.getString("confirmedPlayed:plan-1")).toBeUndefined();
    expect(app.queryClient.getQueryData(["me"])).toBeUndefined();
    expect(app.cacheStore.getString(CACHE_STORE_KEY)).toBeUndefined();
    expect(wiped.images).toHaveBeenCalledTimes(1);
    expect(wiped.files).toHaveBeenCalledTimes(1);
    expect(wiped.notices).toHaveBeenCalledTimes(1);
    expect(wiped.telemetry).toHaveBeenCalledTimes(1);
    expect(app.transport.callsTo("POST /auth/sign-out")).toHaveLength(0);
  });

  it("sign out with no network still wipes the phone and empties the keychain", async () => {
    const app = await createTestApp({
      me: meFixture(),
      welcomeSeen: true,
      acceptedNotice: "2026-12-09",
      routes: { "POST /auth/sign-out": new TypeError("Network request failed") },
    });
    await fetchMe(app.deps.api);
    app.cacheStore.set(CACHE_STORE_KEY, "{}");
    await expect(app.deps.session.signOut()).resolves.toBeUndefined();
    await settle();
    expect(app.deps.session.getState().status).toBe("signed_out");
    expect(await app.secure.get(SECRET_KEYS.refreshToken)).toBeNull();
    expect(app.prefs.getString(PREF_KEYS.userId)).toBeUndefined();
    expect(app.prefs.getString(PREF_KEYS.acceptedNotice)).toBeUndefined();
    expect(app.cacheStore.getString(CACHE_STORE_KEY)).toBeUndefined();
  });

  // S6: the server call was dropped when it failed, and the session stayed alive on the server.
  it("a sign-out the server did not hear is sent again once the network answers", async () => {
    const app = await createTestApp({
      me: meFixture(),
      welcomeSeen: true,
      routes: { "POST /auth/sign-out": [new TypeError("Network request failed"), { status: 204, text: "", retryAfter: null }] },
    });
    await fetchMe(app.deps.api);
    await app.deps.session.signOut();
    await settle();
    expect(await app.secure.get(SECRET_KEYS.pendingRevoke)).not.toBeNull();
    app.deps.connectivity.report(false);
    app.deps.connectivity.report(true);
    await waitFor(async () => expect(await app.secure.get(SECRET_KEYS.pendingRevoke)).toBeNull());
    expect(app.transport.callsTo("POST /auth/sign-out")).toHaveLength(2);
  });

  it("sign out starts with the phone's own wipe, so the server calls cannot hold it", async () => {
    const app = await createTestApp({
      me: meFixture(),
      routes: { "POST /auth/sign-out": () => new Promise<never>(() => {}) },
    });
    await fetchMe(app.deps.api);
    await app.deps.session.signOut();
    expect(app.deps.session.getState().status).toBe("signed_out");
    expect(await app.secure.get(SECRET_KEYS.refreshToken)).toBeNull();
  });

  it("a wipe step that throws still ends the session and empties the keychain", async () => {
    const stopTelemetry = jest.fn();
    const app = await createTestApp({
      me: meFixture(),
      welcomeSeen: true,
      routes: { "POST /auth/sign-out": { status: 204, text: "", retryAfter: null } },
      clearImages: async () => {
        throw new Error("image cache");
      },
      stopTelemetry,
    });
    await fetchMe(app.deps.api);
    app.cacheStore.set(CACHE_STORE_KEY, "{}");
    await expect(app.deps.session.signOut()).resolves.toBeUndefined();
    expect(app.deps.session.getState()).toEqual({ status: "signed_out", userId: null });
    expect(await app.secure.get(SECRET_KEYS.refreshToken)).toBeNull();
    expect(app.prefs.getString(PREF_KEYS.userId)).toBeUndefined();
    expect(app.cacheStore.getString(CACHE_STORE_KEY)).toBeUndefined();
    expect(stopTelemetry).toHaveBeenCalledTimes(1);
  });

  it("the real cache persister writes nothing after sign-out, even when a late cache event arrives", async () => {
    jest.useFakeTimers();
    try {
      const app = await createTestApp({ me: meFixture(), routes: { "POST /auth/sign-out": { status: 204, text: "", retryAfter: null } } });
      await fetchMe(app.deps.api);
      await app.deps.session.signOut();
      const late = { timestamp: 1, buster: "x", clientState: { queries: [], mutations: [] } };
      void app.deps.persister.persistClient(late);
      jest.advanceTimersByTime(5000);
      expect(app.cacheStore.getString(CACHE_STORE_KEY)).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it("after deletion the session ends on the phone only and the phone starts at Welcome", async () => {
    const app = await createTestApp({ me: meFixture(), welcomeSeen: true, acceptedNotice: "2026-12-09" });
    await endAfterDeletion(app.deps.session, app.deps.wipe);
    expect(app.transport.callsTo("POST /auth/sign-out")).toHaveLength(0);
    expect(app.deps.session.getState().status).toBe("signed_out");
    expect(await app.secure.get(SECRET_KEYS.refreshToken)).toBeNull();
    expect(app.deps.localFlags.getSnapshot()).toEqual({
      welcomeSeen: false,
      acceptedNotice: null,
      usageAnswer: null,
      locationAsked: false,
    });
  });
});

describe("the next person on this phone", () => {
  const REVIEW = json(200, { review: myReviewFixture() });

  /** The first one is signed in, asks for something, signs out while `route` waits, and the next one signs in. Then `route` answers. */
  async function signOutDuring(route: string, answer: RawResponse) {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reached = jest.fn();
    const app = await createTestApp({
      me: meFixture(),
      routes: {
        "PUT /events/ev-1/review": REVIEW,
        "POST /auth/sign-out": { status: 204, text: "", retryAfter: null },
        [route]: [
          async () => {
            reached();
            await held;
            return answer;
          },
          answer,
        ],
      },
    });
    if (route !== "POST /auth/refresh") await fetchMe(app.deps.api);
    const asked = writeReview(app.deps.api, "ev-1", { rating: 4, newcomerFriendly: "yes", wasWelcomed: true, wouldReturn: true }).then(
      () => "answered",
      (error: unknown) => (isApiError(error) ? error.kind : error),
    );
    await waitFor(() => expect(reached).toHaveBeenCalled());
    await app.deps.session.signOut();
    await app.deps.session.signIn(tokenPairBody("member-2", "next", 15 * 60_000, Date.now()));
    release();
    return { app, outcome: await asked, reviews: app.transport.callsTo("PUT /events/ev-1/review") };
  }

  it("is not sent the first one's request again after a 401, nor signed out by it", async () => {
    const { app, outcome, reviews } = await signOutDuring("PUT /events/ev-1/review", json(401, {}));
    expect(outcome).toBe("unauthorised");
    expect(reviews).toHaveLength(1);
    expect(app.deps.session.getState()).toEqual({ status: "signed_in", userId: "member-2" });
  });

  it("does not get the first one's answer, which a screen would write into their cache", async () => {
    const { outcome } = await signOutDuring("PUT /events/ev-1/review", REVIEW);
    expect(outcome).toBe("unauthorised");
  });

  it("does not send the first one's request that was waiting for a token", async () => {
    const { app, outcome, reviews } = await signOutDuring(
      "POST /auth/refresh",
      json(200, tokenPairBody("member-1", "late", 15 * 60_000, Date.now())),
    );
    expect(outcome).toBe("unauthorised");
    expect(reviews).toHaveLength(0);
    expect(app.deps.session.getState()).toEqual({ status: "signed_in", userId: "member-2" });
  });
});
