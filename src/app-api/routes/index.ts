import type { AppContext, Route } from "../context.js";
import { activityRoutes } from "./activity.js";
import { authRoutes } from "./auth.js";
import { configRoutes } from "./config.js";
import { deviceRoutes } from "./devices.js";
import { fileRoutes } from "./files.js";
import { goingAloneRoutes } from "./goingAlone.js";
import { healthRoutes } from "./health.js";
import { locationRoutes } from "./location.js";
import { meRoutes } from "./me.js";
import { noticeRoutes } from "./notices.js";
import { reelRoutes } from "./reels.js";
import { reviewRoutes } from "./reviews.js";
import { rsvpRoutes } from "./rsvp.js";
import { statsRoutes } from "./stats.js";
import { testOnlyRoutes } from "./testOnly.js";
import { whatsappWebhookRoutes } from "./whatsappWebhook.js";

/**
 * The route table for one app context. Later milestones add their route lists here. The staging test routes are in the table only
 * outside production and only when a test token is set; in production they are not registered at all.
 */
export function appRoutes(app: AppContext): Route[] {
  const routes = [
    ...healthRoutes,
    ...configRoutes,
    ...authRoutes,
    ...whatsappWebhookRoutes,
    ...fileRoutes,
    ...meRoutes,
    ...reelRoutes,
    ...reviewRoutes,
    ...noticeRoutes,
    ...deviceRoutes,
    ...activityRoutes,
    ...goingAloneRoutes,
    ...rsvpRoutes,
    ...statsRoutes,
    ...locationRoutes,
  ];
  if (app.config.env !== "production" && app.config.stagingTestToken !== null) routes.push(...testOnlyRoutes);
  if (app.extraRoutes) routes.push(...app.extraRoutes);
  return routes;
}
