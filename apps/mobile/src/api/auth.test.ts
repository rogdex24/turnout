import { isApiError } from "../model/apiError";
import { createSession } from "./auth";
import { createConnectivity } from "./connectivity";
import { memoryKv, PREF_KEYS } from "./prefs";
import { memorySecretStore, SECRET_KEYS } from "./secureStorage";
import { json, scriptedTransport, tokenPairBody } from "./testing";

const NOW = Date.parse("2026-11-01T10:00:00Z");

function setup(replies: Parameters<typeof scriptedTransport>[0], options: { stored?: string; clock?: { now: number } } = {}) {
  const { transport, calls } = scriptedTransport(replies);
  const secure = memorySecretStore(options.stored ? { [SECRET_KEYS.refreshToken]: options.stored } : {});
  const prefs = memoryKv();
  const clock = options.clock ?? { now: NOW };
  const revoke = jest.fn(async (_accessToken: string) => {});
  const startRevoke = jest.fn(() => revoke);
  const session = createSession({
    secure,
    prefs,
    origin: "https://api.example.com",
    transport,
    now: () => clock.now,
    startRevoke,
    retryRevoke: revoke,
  });
  return { session, secure, prefs, calls, clock, revoke, startRevoke };
}

/** Lets the background revoke run to its end. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test("with no stored refresh token the person is signed out", async () => {
  const { session } = setup([]);
  await session.load();
  expect(session.getState()).toEqual({ status: "signed_out", userId: null });
  expect(await session.accessToken()).toBeNull();
});

test("a stored refresh token means signed in, and the first call refreshes", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const { session, secure, calls } = setup([json(200, pair)], { stored: "refresh-old-0123456789abcdef" });
  await session.load();
  expect(session.getState().status).toBe("signed_in");
  expect(await session.accessToken()).toBe(pair.accessToken);
  expect(JSON.parse(calls[0]?.body as string)).toEqual({ refreshToken: "refresh-old-0123456789abcdef" });
  expect(await secure.get(SECRET_KEYS.refreshToken)).toBe(pair.refreshToken);
  expect(session.getState().userId).toBe("01USER");
});

test("sign in keeps the access token in memory and the refresh token in the keychain", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const { session, secure, prefs, calls } = setup([]);
  await session.load();
  await session.signIn(pair);
  expect(await session.accessToken()).toBe(pair.accessToken);
  expect(calls).toHaveLength(0);
  expect(secure.dump()).toEqual({ [SECRET_KEYS.refreshToken]: pair.refreshToken });
  expect(prefs.getString(PREF_KEYS.userId)).toBe("01USER");
  expect(JSON.stringify(secure.dump())).not.toContain(pair.accessToken);
});

test("parallel callers share one refresh", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { session, calls } = setup([() => json(200, pair)], { stored: "refresh-old-0123456789abcdef" });
  await session.load();
  const results = Promise.all([session.accessToken(), session.accessToken(), session.refreshAfterUnauthorised("stale")]);
  release();
  await gate;
  expect(await results).toEqual([pair.accessToken, pair.accessToken, pair.accessToken]);
  expect(calls).toHaveLength(1);
});

test("a token close to expiry is refreshed before the call", async () => {
  const first = tokenPairBody("01USER", "n1", 20_000, NOW);
  const second = tokenPairBody("01USER", "n2", 900_000, NOW);
  const { session, calls } = setup([json(200, second)]);
  await session.load();
  await session.signIn(first);
  expect(await session.accessToken()).toBe(second.accessToken);
  expect(calls).toHaveLength(1);
});

test("a 401 for a token another request already replaced does not rotate again", async () => {
  const first = tokenPairBody("01USER", "n1", 900_000, NOW);
  const second = tokenPairBody("01USER", "n2", 900_000, NOW);
  const { session, calls } = setup([json(200, second)]);
  await session.load();
  await session.signIn(first);
  await session.signIn(second);
  expect(await session.refreshAfterUnauthorised(first.accessToken)).toBe(second.accessToken);
  expect(calls).toHaveLength(0);
});

test("a refresh the server refuses signs the person out and empties the keychain", async () => {
  const { session, secure, prefs } = setup([json(401, { error: { code: "invalid_refresh", message: "m" } })], {
    stored: "refresh-old-0123456789abcdef",
  });
  const order: string[] = [];
  session.onSignedOut(() => {
    order.push("callback");
  });
  await session.load();
  expect(await session.accessToken()).toBeNull();
  expect(session.getState()).toEqual({ status: "signed_out", userId: null });
  expect(await secure.get(SECRET_KEYS.refreshToken)).toBeNull();
  expect(prefs.getString(PREF_KEYS.userId)).toBeUndefined();
  expect(order).toEqual(["callback"]);
});

test("no network during a refresh is offline, not a sign-out", async () => {
  const { session, secure } = setup([new TypeError("Network request failed")], { stored: "refresh-old-0123456789abcdef" });
  await session.load();
  const error = await session.accessToken().catch((e: unknown) => e);
  expect(isApiError(error) && error.kind).toBe("offline");
  expect(session.getState().status).toBe("signed_in");
  expect(await secure.get(SECRET_KEYS.refreshToken)).toBe("refresh-old-0123456789abcdef");
});

test("a refresh tells connectivity whether the server answered", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const { transport } = scriptedTransport([new TypeError("Network request failed"), json(200, pair)]);
  const connectivity = createConnectivity();
  const secure = memorySecretStore({ [SECRET_KEYS.refreshToken]: "refresh-old-0123456789abcdef" });
  const session = createSession({ secure, prefs: memoryKv(), origin: "https://api.example.com", transport, now: () => NOW, connectivity });
  await session.load();
  await session.accessToken().catch(() => null);
  expect(connectivity.isOffline()).toBe(true);
  expect(await session.accessToken()).toBe(pair.accessToken);
  expect(connectivity.isOffline()).toBe(false);
});

test("a server error during a refresh keeps the session", async () => {
  const { session } = setup([json(503, {})], { stored: "refresh-old-0123456789abcdef" });
  await session.load();
  await expect(session.accessToken()).rejects.toMatchObject({ kind: "offline" });
  expect(session.getState().status).toBe("signed_in");
});

test("sign out clears the phone first, then tells the server with the token it held", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const { session, secure, prefs, revoke, startRevoke } = setup([]);
  await session.load();
  await session.signIn(pair);
  await session.signOut();
  expect(startRevoke).toHaveBeenCalledTimes(1);
  expect(secure.dump()).not.toHaveProperty(SECRET_KEYS.refreshToken);
  expect(prefs.getString(PREF_KEYS.userId)).toBeUndefined();
  expect(session.getState().status).toBe("signed_out");
  await settle();
  expect(revoke).toHaveBeenCalledWith(pair.accessToken);
  // The server confirmed, so nothing is left to send again.
  expect(secure.dump()).toEqual({});
});

test("sign out does not wait for the server", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const { session, secure, revoke } = setup([]);
  revoke.mockImplementation(() => new Promise<void>(() => {}));
  await session.load();
  await session.signIn(pair);
  await session.signOut();
  await settle();
  expect(revoke).toHaveBeenCalled();
  // Only the token kept to end the session on the server later; nothing that signs anyone in.
  expect(secure.dump()).toEqual({ [SECRET_KEYS.pendingRevoke]: pair.refreshToken });
  expect(session.getState().status).toBe("signed_out");
});

test("sign out with no network still clears the phone", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const { session, secure, revoke } = setup([]);
  revoke.mockRejectedValue(new TypeError("Network request failed"));
  await session.load();
  await session.signIn(pair);
  await expect(session.signOut()).resolves.toBeUndefined();
  await settle();
  expect(secure.dump()).toEqual({ [SECRET_KEYS.pendingRevoke]: pair.refreshToken });
  expect(session.getState().status).toBe("signed_out");
});

// S6: a sign-out with no network dropped the server call, and the refresh session stayed alive on the server.
test("a revoke the server never confirmed is kept apart from the session and sent again on the next start", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const fresh = tokenPairBody("01USER", "n2", 900_000, NOW);
  const { session, secure, revoke, calls } = setup([json(200, fresh)]);
  revoke.mockRejectedValueOnce(new TypeError("Network request failed"));
  await session.load();
  await session.signIn(pair);
  await session.signOut();
  await settle();
  await session.load();
  expect(session.getState().status).toBe("signed_out");
  await session.retryPendingRevoke();
  expect(JSON.parse(calls[0]?.body as string)).toEqual({ refreshToken: pair.refreshToken });
  expect(revoke).toHaveBeenLastCalledWith(fresh.accessToken);
  expect(secure.dump()).toEqual({});
});

test("a kept revoke stays while the server is out of reach, and is dropped once the server has ended the session", async () => {
  const { session, secure, revoke } = setup([new TypeError("Network request failed"), json(401, {})]);
  await secure.set(SECRET_KEYS.pendingRevoke, "refresh-old-0123456789abcdef");
  await session.retryPendingRevoke();
  expect(secure.dump()).toEqual({ [SECRET_KEYS.pendingRevoke]: "refresh-old-0123456789abcdef" });
  await session.retryPendingRevoke();
  expect(secure.dump()).toEqual({});
  expect(revoke).not.toHaveBeenCalled();
});

test("a callback that throws does not keep the keychain, the member id or the state from ending", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const { session, secure, prefs } = setup([]);
  const second = jest.fn();
  session.onSignedOut(() => {
    throw new Error("wipe failed");
  });
  session.onSignedOut(second);
  await session.load();
  await session.signIn(pair);
  await expect(session.signOut()).resolves.toBeUndefined();
  expect(second).toHaveBeenCalledTimes(1);
  expect(secure.dump()).not.toHaveProperty(SECRET_KEYS.refreshToken);
  expect(prefs.getString(PREF_KEYS.userId)).toBeUndefined();
  expect(session.getState()).toEqual({ status: "signed_out", userId: null });
});

test("while the sign-out callbacks run the session is signing out, with no member id", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const { session } = setup([]);
  const seen: unknown[] = [];
  session.onSignedOut(() => {
    seen.push(session.getState());
  });
  await session.load();
  await session.signIn(pair);
  await session.signOut();
  expect(seen).toEqual([{ status: "signing_out", userId: null }]);
  expect(session.getState()).toEqual({ status: "signed_out", userId: null });
});

test("a keychain that will not empty still leaves the session signed out, and the fault is reported", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const { session, secure, prefs } = setup([]);
  await session.load();
  await session.signIn(pair);
  jest.spyOn(secure, "remove").mockRejectedValue(new Error("keychain"));
  await expect(session.signOut()).rejects.toThrow("keychain");
  expect(prefs.getString(PREF_KEYS.userId)).toBeUndefined();
  expect(session.getState().status).toBe("signed_out");
});

test("sign out with no access token yet gets one from a refresh before it tells the server", async () => {
  const pair = tokenPairBody("01USER", "n2", 900_000, NOW);
  const { session, secure, calls, revoke } = setup([json(200, pair)], { stored: "refresh-old-0123456789abcdef" });
  await session.load();
  await session.signOut();
  expect(session.getState().status).toBe("signed_out");
  expect(secure.dump()).not.toHaveProperty(SECRET_KEYS.refreshToken);
  await settle();
  expect(JSON.parse(calls[0]?.body as string)).toEqual({ refreshToken: "refresh-old-0123456789abcdef" });
  expect(revoke).toHaveBeenCalledWith(pair.accessToken);
  expect(secure.dump()).toEqual({});
});

test("sign out with a token about to expire gets a fresh one first", async () => {
  const stale = tokenPairBody("01USER", "n1", 10_000, NOW);
  const fresh = tokenPairBody("01USER", "n2", 900_000, NOW);
  const { session, revoke, calls } = setup([json(200, fresh)]);
  await session.load();
  await session.signIn(stale);
  await session.signOut();
  await settle();
  expect(calls).toHaveLength(1);
  expect(revoke).toHaveBeenCalledWith(fresh.accessToken);
});

test("a refresh that is refused at sign-out still ends the session and tries the token it held", async () => {
  const stale = tokenPairBody("01USER", "n1", 10_000, NOW);
  const { session, secure, revoke } = setup([json(401, {})]);
  await session.load();
  await session.signIn(stale);
  await session.signOut();
  await settle();
  expect(secure.dump()).toEqual({});
  expect(revoke).toHaveBeenCalledWith(stale.accessToken);
});

test("a refresh that lands after sign-out does not sign the person back in", async () => {
  const pair = tokenPairBody("01USER", "n2", 900_000, NOW);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const secure = memorySecretStore({ [SECRET_KEYS.refreshToken]: "refresh-old-0123456789abcdef" });
  const session = createSession({
    secure,
    prefs: memoryKv(),
    origin: "https://api.example.com",
    transport: async () => {
      await gate;
      return json(200, pair);
    },
    now: () => NOW,
  });
  await session.load();
  const pending = session.accessToken();
  await session.signOut();
  release();
  await pending;
  await settle();
  expect(session.getState().status).toBe("signed_out");
  expect(secure.dump()).toEqual({});
});

test("subscribers hear about every change", async () => {
  const pair = tokenPairBody("01USER", "n1", 900_000, NOW);
  const { session } = setup([]);
  const listener = jest.fn();
  session.subscribe(listener);
  await session.load();
  await session.signIn(pair);
  await session.signOut();
  // Load, sign-in, then signing out and signed out.
  expect(listener).toHaveBeenCalledTimes(4);
});

test("sign-out revokes the result of a pending rotation without refreshing again", async () => {
  const pair = tokenPairBody("01USER", "n2", 900_000, NOW);
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const transport = jest.fn(async () => {
    await gate;
    return json(200, pair);
  });
  const revoke = jest.fn(async (_token: string) => {});
  const secure = memorySecretStore({ [SECRET_KEYS.refreshToken]: "refresh-old-0123456789abcdef" });
  const session = createSession({ secure, prefs: memoryKv(), origin: "https://api.example.com", transport, startRevoke: () => revoke });

  await session.load();
  const pending = session.accessToken();
  await session.signOut();
  expect(session.getState().status).toBe("signed_out");
  expect(secure.dump()[SECRET_KEYS.refreshToken]).toBeUndefined();
  release();

  expect(await pending).toBeNull();
  await settle();
  expect(transport).toHaveBeenCalledTimes(1);
  expect(revoke).toHaveBeenCalledWith(pair.accessToken);
});

test("sign-out clears a refresh write already in progress without publishing signed in", async () => {
  const pair = tokenPairBody("01USER", "n2", 900_000, NOW);
  const { session, secure, prefs, revoke, calls } = setup([json(200, pair)], { stored: "refresh-old-0123456789abcdef" });
  const write = secure.set;
  let writing = () => {};
  let release = () => {};
  const started = new Promise<void>((resolve) => {
    writing = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  jest.spyOn(secure, "set").mockImplementation(async (key, value) => {
    writing();
    await gate;
    await write(key, value);
  });
  await session.load();
  const statuses: string[] = [];
  session.subscribe(() => statuses.push(session.getState().status));

  const pending = session.accessToken();
  await started;
  const signOut = session.signOut();
  expect(session.getState().status).toBe("signing_out");
  await settle();
  release();

  await signOut;
  expect(await pending).toBeNull();
  expect(statuses).toEqual(["signing_out", "signed_out"]);
  expect(secure.dump()[SECRET_KEYS.refreshToken]).toBeUndefined();
  expect(prefs.getString(PREF_KEYS.userId)).toBeUndefined();
  await settle();
  expect(calls).toHaveLength(1);
  expect(revoke).toHaveBeenCalledWith(pair.accessToken);
});
