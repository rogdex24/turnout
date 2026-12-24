import {
  type OtpChallengeResponse,
  type OtpDeliveryStatus,
  otpChallengeResponseSchema,
  otpStatusResponseSchema,
  type TokenPair,
  tokenPairSchema,
} from "@turnout/contract/app/auth";
import { z } from "zod";
import { ApiError, isApiError, offlineError } from "../model/apiError";
import { jwtSubject } from "../model/jwt";
import { type ApiClient, buildUrl, type SessionPort, type Transport } from "./client";
import type { Connectivity } from "./connectivity";
import { type KeyValueStore, PREF_KEYS } from "./prefs";
import { SECRET_KEYS, type SecretStore } from "./secureStorage";

/** `signing_out` covers the wipe at sign-out: the tokens are gone but the phone still holds the member's data, so no screen may read or show it. */
export type SessionStatus = "loading" | "signing_out" | "signed_out" | "signed_in";

export interface SessionState {
  status: SessionStatus;
  /** The member id from the access token. Names the cache; never sent anywhere. */
  userId: string | null;
}

export interface Session extends SessionPort {
  getState(): SessionState;
  subscribe(listener: () => void): () => void;
  /** Reads the refresh token from the keychain. Call once at start. */
  load(): Promise<void>;
  signIn(pair: TokenPair): Promise<void>;
  /** Ends the session on this phone only. For after the account was deleted, when the server has no session left to end. */
  endLocal(): Promise<void>;
  /** Runs when the session ends for any reason (sign-out, a refresh the server refused), before the keychain is emptied. */
  onSignedOut(callback: () => void | Promise<void>): void;
  /** Sends again the end of a signed-out session the server never confirmed. Call at start and when the network is back. */
  retryPendingRevoke(): Promise<void>;
}

export interface SessionDeps {
  secure: SecretStore;
  prefs: KeyValueStore;
  origin: string;
  transport: Transport;
  now?: () => number;
  /** Told whether each refresh got an answer, like every other call, so a dead network at refresh shows and pauses as offline. */
  connectivity?: Connectivity;
  /**
   * Called when sign-out starts, before anything is wiped, so it can take what it needs from the phone. It returns the call that
   * tells the server to end the session; that call runs in the background once this phone is signed out, with a token that works.
   */
  startRevoke?: () => (accessToken: string) => Promise<void>;
  /** Ends a session on the server with its access token, for `retryPendingRevoke`. */
  retryRevoke?: (accessToken: string) => Promise<void>;
}

/** An access token with less than this left is refreshed before the request, so a call does not start with a token that dies mid-flight. */
const REFRESH_MARGIN_MS = 30_000;

type RefreshOutcome = { kind: "ok"; pair: TokenPair } | { kind: "rejected" } | { kind: "unreachable" };

export function createSession({
  secure,
  prefs,
  origin,
  transport,
  now = Date.now,
  connectivity,
  startRevoke,
  retryRevoke,
}: SessionDeps): Session {
  let state: SessionState = { status: "loading", userId: null };
  let accessToken: string | null = null;
  let accessExpiresAt = 0;
  let refreshToken: string | null = null;
  let inFlight: Promise<string | null> | null = null;
  // The refresh call behind `inFlight`, so a sign-out in the middle of it ends the session that call creates, not the old one.
  let rotation: Promise<RefreshOutcome> | null = null;
  // Keychain writes of a new pair, one after another. Sign-out waits for them, so a write never lands after the token is removed.
  let adoption: Promise<unknown> = Promise.resolve();
  // Counts the endings of a session, so a refresh that was in the air when the person signed out does not sign them back in, and the
  // client can tell a request of theirs from one of the next person.
  let ending = 0;
  const listeners = new Set<() => void>();
  const signedOutCallbacks: (() => void | Promise<void>)[] = [];

  function set(next: SessionState) {
    state = next;
    for (const listener of listeners) listener();
  }

  /** Saves and uses a new pair, unless the session ended before or while it was saved. True when it was used. */
  function adopt(pair: TokenPair): Promise<boolean> {
    const startedAt = ending;
    const next = adoption.then(async () => {
      if (ending !== startedAt) return false;
      // The rotated refresh token is saved before anything else uses the new pair, so a crash after this point still has a usable one.
      await secure.set(SECRET_KEYS.refreshToken, pair.refreshToken);
      if (ending !== startedAt) return false;
      use(pair);
      return true;
    });
    adoption = next.catch(() => undefined);
    return next;
  }

  function use(pair: TokenPair) {
    refreshToken = pair.refreshToken;
    accessToken = pair.accessToken;
    accessExpiresAt = Date.parse(pair.accessExpiresAt);
    const userId = jwtSubject(pair.accessToken) ?? state.userId;
    if (userId) prefs.set(PREF_KEYS.userId, userId);
    set({ status: "signed_in", userId });
  }

  async function postRefresh(token: string): Promise<RefreshOutcome> {
    let response: Awaited<ReturnType<Transport>>;
    try {
      response = await transport({
        method: "POST",
        url: buildUrl(origin, "app", "/auth/refresh"),
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: token }),
      });
    } catch {
      connectivity?.report(false);
      return { kind: "unreachable" };
    }
    connectivity?.report(true);
    try {
      if (response.status === 401 || response.status === 400) return { kind: "rejected" };
      if (response.status !== 200) return { kind: "unreachable" };
      const parsed = tokenPairSchema.safeParse(JSON.parse(response.text));
      return parsed.success ? { kind: "ok", pair: parsed.data } : { kind: "unreachable" };
    } catch {
      return { kind: "unreachable" };
    }
  }

  /**
   * Ends a signed-out session on the server: with the held access token while it has time left, else with one from a refresh of the
   * held refresh token. The refresh token waits in `pendingRevoke` until the server confirms, so a failure is sent again later. A
   * refresh the server refuses means it has already ended the session.
   */
  async function revokeHeld(
    held: { access: string | null; expiresAt: number; refresh: string | null; rotation?: Promise<RefreshOutcome> | null },
    revoke: (token: string) => Promise<void>,
  ) {
    let token = held.access;
    // A refresh in the air at sign-out rotates the session: end what it returns, and never send the rotated token again.
    const pending = held.rotation ?? null;
    if (pending !== null || (held.refresh !== null && (token === null || held.expiresAt - now() <= REFRESH_MARGIN_MS))) {
      const outcome = await (pending ?? postRefresh(held.refresh as string));
      if (outcome.kind === "rejected") await secure.remove(SECRET_KEYS.pendingRevoke);
      if (outcome.kind === "ok") {
        // The server rotated it: the new refresh token is the one a later retry needs.
        await secure.set(SECRET_KEYS.pendingRevoke, outcome.pair.refreshToken);
        token = outcome.pair.accessToken;
      }
    }
    if (token === null) return;
    await revoke(token);
    await secure.remove(SECRET_KEYS.pendingRevoke);
  }

  // One revoke at a time, so a retry on reconnect does not race the one sign-out started with the same refresh token.
  let revoking: Promise<void> | null = null;
  function revokeOnce(run: () => Promise<void>): Promise<void> {
    revoking ??= run()
      .catch(() => {
        // Kept in `pendingRevoke` for the next start or reconnect.
      })
      .finally(() => {
        revoking = null;
      });
    return revoking;
  }

  async function endSession(options: { revokeOnServer: boolean }) {
    ending += 1;
    let revoke: ReturnType<NonNullable<typeof startRevoke>> | undefined;
    try {
      revoke = options.revokeOnServer ? startRevoke?.() : undefined;
    } catch {
      // The server call is best effort; a fault in getting it ready does not keep the person signed in.
    }
    const held = { access: accessToken, expiresAt: accessExpiresAt, refresh: refreshToken, rotation };
    accessToken = null;
    refreshToken = null;
    accessExpiresAt = 0;
    // Without this the member's queries refetch with no token while the wipe runs, and their failures show as an error screen.
    set({ status: "signing_out", userId: null });
    if (revoke && held.refresh !== null) {
      try {
        // shortcut: one slot, so a second unconfirmed sign-out replaces the first, whose session then lapses when its token runs out.
        await secure.set(SECRET_KEYS.pendingRevoke, held.refresh);
      } catch {
        // Without the slot the call below is still tried once.
      }
    }
    try {
      // One callback that fails does not keep the others, the keychain or the state from ending.
      for (const callback of signedOutCallbacks) {
        try {
          await callback();
        } catch {
          // Whatever it could not empty, the person is signed out.
        }
      }
    } finally {
      try {
        await adoption;
        await secure.remove(SECRET_KEYS.refreshToken);
      } finally {
        prefs.remove(PREF_KEYS.userId);
        set({ status: "signed_out", userId: null });
        // The phone is signed out before the server is asked, so a slow or missing network never holds the person on a screen of theirs.
        const call = revoke;
        if (call) void revokeOnce(() => revokeHeld(held, call));
      }
    }
  }

  /** One refresh at a time. The server rotates the token and only forgives a retry for 30 seconds, so two parallel calls must share one. */
  function refresh(): Promise<string | null> {
    if (inFlight) return inFlight;
    const token = refreshToken;
    if (token === null) return Promise.resolve(null);
    const startedAt = ending;
    const call = postRefresh(token);
    rotation = call;
    inFlight = (async () => {
      const outcome = await call;
      if (ending !== startedAt) return null;
      if (outcome.kind === "ok") return (await adopt(outcome.pair)) ? outcome.pair.accessToken : null;
      if (outcome.kind === "rejected") {
        await endSession({ revokeOnServer: false });
        return null;
      }
      throw offlineError();
    })().finally(() => {
      inFlight = null;
      if (rotation === call) rotation = null;
    });
    return inFlight;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onSignedOut: (callback) => void signedOutCallbacks.push(callback),
    async load() {
      const startedAt = ending;
      const stored = await secure.get(SECRET_KEYS.refreshToken);
      // A sign-out while the keychain was read wins.
      if (ending !== startedAt) return;
      refreshToken = stored;
      if (refreshToken === null) {
        set({ status: "signed_out", userId: null });
        return;
      }
      set({ status: "signed_in", userId: prefs.getString(PREF_KEYS.userId) ?? null });
    },
    async signIn(pair) {
      await adopt(pair);
    },
    async accessToken() {
      if (refreshToken === null) return null;
      if (accessToken !== null && accessExpiresAt - now() > REFRESH_MARGIN_MS) return accessToken;
      return refresh();
    },
    async refreshAfterUnauthorised(failedToken) {
      // Another request already refreshed while this one was in flight: use that token, do not rotate again.
      if (accessToken !== null && accessToken !== failedToken && accessExpiresAt - now() > 0) return accessToken;
      return refresh();
    },
    signOut: () => endSession({ revokeOnServer: true }),
    retryPendingRevoke: () =>
      revokeOnce(async () => {
        const refresh = await secure.get(SECRET_KEYS.pendingRevoke);
        if (refresh !== null && retryRevoke) await revokeHeld({ access: null, expiresAt: 0, refresh }, retryRevoke);
      }),
    endLocal: () => endSession({ revokeOnServer: false }),
    endings: () => ending,
  };
}

/** POST /auth/otp. `bad_phone` is a 400, a refusal (ban, block) is a 403 `sign_in_unavailable`, a cap is 429 or 503. */
export function requestOtp(api: ApiClient, phone: string): Promise<OtpChallengeResponse> {
  return api.request({
    method: "POST",
    path: "/auth/otp",
    auth: false,
    body: { phone, purpose: "sign_in" },
    schema: otpChallengeResponseSchema,
  });
}

export function verifyOtp(
  api: ApiClient,
  input: { challengeId: string; phone: string; code: string; noticeVersion: string },
): Promise<TokenPair> {
  return api.request({ method: "POST", path: "/auth/otp/verify", auth: false, body: input, schema: tokenPairSchema });
}

export async function otpDeliveryStatus(api: ApiClient, challengeId: string): Promise<OtpDeliveryStatus | null> {
  try {
    const { deliveryStatus } = await api.request({
      path: `/auth/otp/${encodeURIComponent(challengeId)}`,
      auth: false,
      schema: otpStatusResponseSchema,
    });
    return deliveryStatus;
  } catch (error) {
    if (isApiError(error) && error.kind === "not_found") return null;
    throw error;
  }
}

export function revokeOnServer(api: ApiClient): (accessToken: string) => Promise<void> {
  return (accessToken) =>
    api
      .request({
        method: "POST",
        path: "/auth/sign-out",
        auth: false,
        headers: { authorization: `Bearer ${accessToken}` },
        schema: z.void(),
      })
      .then(() => undefined);
}

export { ApiError };
