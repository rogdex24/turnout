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
}

export interface SessionDeps {
  secure: SecretStore;
  prefs: KeyValueStore;
  origin: string;
  transport: Transport;
  now?: () => number;
  /**
   * Called when sign-out starts, before anything is wiped, so it can take what it needs from the phone. It returns the call that
   * tells the server to end the session; that call runs in the background once this phone is signed out, with a token that works.
   */
  startRevoke?: () => (accessToken: string) => Promise<void>;
}

/** An access token with less than this left is refreshed before the request, so a call does not start with a token that dies mid-flight. */
const REFRESH_MARGIN_MS = 30_000;

type RefreshOutcome = { kind: "ok"; pair: TokenPair } | { kind: "rejected" } | { kind: "unreachable" };

export function createSession({ secure, prefs, origin, transport, now = Date.now, startRevoke }: SessionDeps): Session {
  let state: SessionState = { status: "loading", userId: null };
  let accessToken: string | null = null;
  let accessExpiresAt = 0;
  let refreshToken: string | null = null;
  let inFlight: { outcome: Promise<RefreshOutcome>; access: Promise<string | null> } | null = null;
  let adoption = Promise.resolve();
  let teardown: Promise<void> | null = null;
  // Counts the endings of a session, so a refresh that was in the air when the person signed out does not sign them back in.
  let ending = 0;
  const listeners = new Set<() => void>();
  const signedOutCallbacks: (() => void | Promise<void>)[] = [];

  function set(next: SessionState) {
    state = next;
    for (const listener of listeners) listener();
  }

  function adopt(pair: TokenPair): Promise<boolean> {
    if (teardown) return Promise.resolve(false);
    const startedAt = ending;
    const next = adoption.then(async () => {
      if (ending !== startedAt) return false;
      // Save the replacement before callers can use it. Sign-out waits for this write before removing the token.
      await secure.set(SECRET_KEYS.refreshToken, pair.refreshToken);
      if (ending !== startedAt) return false;
      refreshToken = pair.refreshToken;
      accessToken = pair.accessToken;
      accessExpiresAt = Date.parse(pair.accessExpiresAt);
      const userId = jwtSubject(pair.accessToken) ?? state.userId;
      if (userId) prefs.set(PREF_KEYS.userId, userId);
      set({ status: "signed_in", userId });
      return true;
    });
    adoption = next.then(() => undefined, () => undefined);
    return next;
  }

  async function postRefresh(token: string): Promise<RefreshOutcome> {
    try {
      const response = await transport({
        method: "POST",
        url: buildUrl(origin, "app", "/auth/refresh"),
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: token }),
      });
      if (response.status === 401 || response.status === 400) return { kind: "rejected" };
      if (response.status !== 200) return { kind: "unreachable" };
      const parsed = tokenPairSchema.safeParse(JSON.parse(response.text));
      return parsed.success ? { kind: "ok", pair: parsed.data } : { kind: "unreachable" };
    } catch {
      return { kind: "unreachable" };
    }
  }

  async function tokenToRevoke(held: {
    access: string | null;
    expiresAt: number;
    refresh: string | null;
    rotation: Promise<RefreshOutcome> | undefined;
  }): Promise<string | null> {
    // A rotation can invalidate the held access token even if it still has time left.
    if (held.rotation) {
      const outcome = await held.rotation;
      return outcome.kind === "ok" ? outcome.pair.accessToken : held.access;
    }
    if (held.access !== null && held.expiresAt - now() > REFRESH_MARGIN_MS) return held.access;
    if (held.refresh === null) return held.access;
    const outcome = await postRefresh(held.refresh);
    return outcome.kind === "ok" ? outcome.pair.accessToken : held.access;
  }

  async function revokeInBackground(held: Parameters<typeof tokenToRevoke>[0], revoke: (accessToken: string) => Promise<void>) {
    try {
      const token = await tokenToRevoke(held);
      if (token) await revoke(token);
    } catch {
      // Best effort: a phone with no network is signed out all the same, and the server ends the session when its token runs out.
    }
  }

  function endSession(options: { revokeOnServer: boolean }): Promise<void> {
    if (teardown) return teardown;
    ending += 1;
    let revoke: ReturnType<NonNullable<typeof startRevoke>> | undefined;
    try {
      revoke = options.revokeOnServer ? startRevoke?.() : undefined;
    } catch {
      // The server call is best effort; a fault in getting it ready does not keep the person signed in.
    }
    const held = { access: accessToken, expiresAt: accessExpiresAt, refresh: refreshToken, rotation: inFlight?.outcome };
    inFlight = null;
    accessToken = null;
    refreshToken = null;
    accessExpiresAt = 0;
    teardown = adoption.then(async () => {
      // One callback that fails does not keep the others, the keychain or the state from ending.
      for (const callback of signedOutCallbacks) {
        try {
          await callback();
        } catch {
          // Whatever it could not empty, the person is signed out.
        }
      }
      try {
        await secure.remove(SECRET_KEYS.refreshToken);
      } finally {
        teardown = null;
        prefs.remove(PREF_KEYS.userId);
        set({ status: "signed_out", userId: null });
        // The phone is signed out before the server is asked, so a slow or missing network never holds the person on a screen of theirs.
        if (revoke) void revokeInBackground(held, revoke);
      }
    });
    // Without this the member's queries refetch with no token while the wipe runs, and their failures show as an error screen.
    set({ status: "signing_out", userId: null });
    return teardown;
  }

  /** One refresh at a time. The server rotates the token and only forgives a retry for 30 seconds, so two parallel calls must share one. */
  function refresh(): Promise<string | null> {
    if (inFlight) return inFlight.access;
    const token = refreshToken;
    if (token === null) return Promise.resolve(null);
    const startedAt = ending;
    const rotation = postRefresh(token);
    const access = rotation.then(async (outcome) => {
      if (ending !== startedAt) return null;
      if (outcome.kind === "ok") {
        const adopted = await adopt(outcome.pair);
        return adopted && ending === startedAt ? outcome.pair.accessToken : null;
      }
      if (outcome.kind === "rejected") {
        await endSession({ revokeOnServer: false });
        return null;
      }
      throw offlineError();
    }).finally(() => {
      if (inFlight?.outcome === rotation) inFlight = null;
    });
    inFlight = { outcome: rotation, access };
    return access;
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
      if (teardown || ending !== startedAt) return;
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
    endLocal: () => endSession({ revokeOnServer: false }),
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
