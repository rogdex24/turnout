import { otpRequestSchema, otpVerifyRequestSchema, refreshRequestSchema } from "@turnout/contract/app/auth";
import { removeSessionDevices } from "../../social/devices.js";
import { revokeSession } from "../../social/sessions.js";
import { authed } from "../auth.js";
import type { Route } from "../context.js";
import { AppError, notFound } from "../errors.js";
import { ok, parseBody, retryAfter } from "../http.js";
import { challengeDeliveryStatus, requestOtp, verifyOtp } from "../otp.js";
import { consumeAll, enforce, rateKey } from "../rateLimit.js";
import { refreshSession } from "../sessions.js";

export const authRoutes: Route[] = [
  {
    method: "POST",
    pattern: "/auth/otp",
    auth: "none",
    handler: async ({ app, request, ip, now }) => ok(await requestOtp(app, await parseBody(request, otpRequestSchema), ip, now)),
  },
  {
    method: "GET",
    pattern: "/auth/otp/:challengeId",
    auth: "none",
    handler: ({ app, params, now }) => {
      const deliveryStatus = challengeDeliveryStatus(app, params.challengeId as string, now);
      if (deliveryStatus === null) throw notFound();
      return ok({ deliveryStatus });
    },
  },
  {
    method: "POST",
    pattern: "/auth/otp/verify",
    auth: "none",
    handler: async ({ app, request, ip, now }) => {
      // Each challenge allows 5 tries; this bounds the guesses one address makes across many challenges.
      const { otpPepper } = app.config;
      const { rate } = app.config.tunables;
      const limited = consumeAll(
        app.db,
        [
          { name: "ip", key: rateKey(otpPepper, "verify:ip:minute", ip), rule: rate.verifyPerIpMinute },
          { name: "ip", key: rateKey(otpPepper, "verify:ip:day", ip), rule: rate.verifyPerIpDay },
        ],
        now,
      );
      if (!limited.ok)
        throw new AppError(429, "rate_limited", "too many tries, wait a little and try again", retryAfter(limited.retryAfterSeconds));
      return ok(await verifyOtp(app, await parseBody(request, otpVerifyRequestSchema), now));
    },
  },
  {
    method: "POST",
    pattern: "/auth/refresh",
    auth: "none",
    handler: async ({ app, request, ip, now }) => {
      // Counted before the token is read, so a refused call never rotates or revokes anything.
      enforce(app.db, app.config.otpPepper, "refresh:ip:minute", ip, app.config.tunables.rate.refreshPerIpMinute, now);
      return ok(await refreshSession(app, (await parseBody(request, refreshRequestSchema)).refreshToken, now));
    },
  },
  {
    method: "POST",
    pattern: "/auth/sign-out",
    auth: "member",
    handler: (context) => {
      const { app, now } = context;
      const { sessionId } = authed(context);
      // The session's push token goes with it, so a signed-out phone gets no more notices.
      app.db.transaction(() => {
        revokeSession(app.db, sessionId, now);
        removeSessionDevices(app.db, sessionId);
      })();
      return new Response(null, { status: 204, headers: { "cache-control": "private, no-store" } });
    },
  },
];
