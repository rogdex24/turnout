import { type RegisterDeviceResponse, registerDeviceRequestSchema } from "@turnout/contract/app/devices";
import { registerDevice, removeDevice } from "../../social/devices.js";
import { authed } from "../auth.js";
import type { Route } from "../context.js";
import { notFound } from "../errors.js";
import { ok, parseBody } from "../http.js";
import { enforce } from "../rateLimit.js";

export const deviceRoutes: Route[] = [
  {
    method: "POST",
    pattern: "/devices",
    auth: "member",
    handler: async (context) => {
      const { app, now } = context;
      const rule = app.config.tunables.rate.deviceRegisterPerMemberHour;
      enforce(app.db, app.config.otpPepper, "device:register", authed(context).member.id, rule, now);
      const input = await parseBody(context.request, registerDeviceRequestSchema);
      const { member: row, sessionId } = authed(context);
      const device = registerDevice(app.db, { memberId: row.id, sessionId, expoToken: input.expoPushToken, platform: input.platform, now });
      return ok({ deviceId: device.id } satisfies RegisterDeviceResponse);
    },
  },
  {
    method: "DELETE",
    pattern: "/devices/:deviceId",
    auth: "member",
    handler: (context) => {
      // Someone else's device and a device that does not exist are the same 404.
      if (!removeDevice(context.app.db, authed(context).member.id, context.params.deviceId as string)) throw notFound();
      return new Response(null, { status: 204 });
    },
  },
];
