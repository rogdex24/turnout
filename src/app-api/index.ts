import type { Database } from "bun:sqlite";
import { recordPepper } from "../social/bans.js";
import { adjustableClock, type Clock, systemClock } from "../utils/clock.js";
import type { FetchLike } from "../utils/http.js";
import { diskStore, memoryStore, type ObjectStore, s3Store } from "../utils/objectStore.js";
import { createAlerts } from "./alerts.js";
import type { AppContext, LogEntry, Route } from "./context.js";
import { type AppConfig, ConfigError, loadAppConfig } from "./env.js";
import { signedLinker } from "./fileLinks.js";
import { createRouter, handleRequest, type Router } from "./http.js";
import { appRoutes } from "./routes/index.js";
import { expoPushSender } from "./vendors/expoPush.js";
import { fakeOtpSender, type OtpSender } from "./vendors/otpSender.js";
import { fakePushSender, type PushSender } from "./vendors/push.js";
import { whatsappOtpSender } from "./vendors/whatsappOtp.js";

export type { AppContext } from "./context.js";
export { ConfigError } from "./env.js";
export { hostPostResponse } from "./hostPosts.js";
export { OUTBOUND_PREFIX, outboundRedirect } from "./outbound.js";
export { afterRestore, RESTORE_MARKER_SUFFIX } from "./restore.js";
export { countSiteView, SEARCH_LOG_PATH, searchLogResponse, siteFailure } from "./siteStats.js";
export { runTickerPass, startTicker } from "./ticker.js";

/** Where the app API lives. `cli.ts` sends every path under it here and everything else to the site. */
export const APP_PREFIX = "/api/app/";

export interface AppContextOptions {
  db: Database;
  env: Record<string, string | undefined>;
  /** The clock. Staging wraps the real one in an adjustable clock for the test route; leave it out for the system clock. */
  now?: Clock;
  fetch?: FetchLike;
  /** Replaces the sender the settings pick (tests pass a fake they can read). */
  sender?: OtpSender;
  /** Replaces the push sender the settings pick (tests pass a fake they can read). */
  push?: PushSender;
  store?: ObjectStore;
  /** `serve` sets it: a missing TURNOUT_ENV is refused instead of meaning development. */
  requireEnv?: boolean;
  log?: (entry: LogEntry) => void;
  extraRoutes?: Route[];
}

function defaultLog(entry: LogEntry): void {
  console.log(JSON.stringify(entry));
}

function fakeSender(config: AppConfig): OtpSender {
  const sender = fakeOtpSender();
  for (const phone of config.fakeUndeliverable) sender.undeliverablePhones.add(phone);
  return sender;
}

const DISK_STORE_WARNING =
  "Photos and ticket files are on the local disk (OBJECT_STORE=disk) and nothing backs them up. Set OBJECT_STORE=s3 (docs/technical/deploy.md, File storage).";

/** Reads the settings (refusing to start on a bad one) and builds everything a handler needs. */
export async function createAppContext(options: AppContextOptions): Promise<AppContext> {
  const config: AppConfig = await loadAppConfig(options.env, { requireEnv: options.requireEnv });
  const adjust = config.env === "staging" && options.now === undefined ? adjustableClock() : undefined;
  const now: Clock = options.now ?? adjust ?? systemClock;
  const fetch: FetchLike = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const link = signedLinker(config.fileLinkSecret, config.tunables.fileLinkMinutes * 60, now);
  const store =
    options.store ??
    (config.objectStore === "s3" && config.s3 !== null
      ? s3Store(config.s3, { ttlSeconds: config.tunables.fileLinkMinutes * 60 })
      : config.objectStore === "disk"
        ? diskStore({ dir: config.filesDir, link })
        : memoryStore({ now, link }));
  const sender =
    options.sender ??
    (config.otpSender === "whatsapp" && config.whatsapp !== null ? whatsappOtpSender(config.whatsapp, fetch) : fakeSender(config));
  // The settings already refuse OTP_SENDER=fake in production; this catches a fake passed in code, so nobody gets a code that was never sent.
  if (config.env === "production" && (sender as { fake?: boolean }).fake === true) {
    throw new ConfigError("a sender that sends nothing is not allowed in production");
  }
  const push = options.push ?? (config.pushSender === "expo" ? expoPushSender(config.expoAccessToken) : fakePushSender());
  if (config.env === "production" && (push as { fake?: boolean }).fake === true) {
    throw new ConfigError("a push sender that sends nothing is not allowed in production");
  }
  recordPepper(options.db, config.banPepper, now());
  const context: AppContext = {
    db: options.db,
    now,
    config,
    store,
    sender,
    push,
    alerts: createAlerts({ db: options.db, now, fetch, webhookUrl: config.alertWebhookUrl }),
    fetch,
    log: options.log ?? (config.env === "test" ? () => {} : defaultLog),
    extraRoutes: options.extraRoutes,
    adjustClock: adjust,
    codesInFlight: 0,
  };
  if (config.env === "production" && options.store === undefined && config.objectStore === "disk") {
    // Litestream backs up the database only, so a lost disk takes every photo and ticket file with it.
    console.warn(DISK_STORE_WARNING);
    await context.alerts.notify("files_not_backed_up", DISK_STORE_WARNING);
  }
  return context;
}

const routers = new WeakMap<AppContext, Router>();

/** The app API's answer to one request. `peerIp` is the socket's address (`server.requestIP`), used when no proxy header is set. */
export async function appResponse(app: AppContext, request: Request, peerIp: string | null = null): Promise<Response> {
  let router = routers.get(app);
  if (router === undefined) {
    router = createRouter(appRoutes(app));
    routers.set(app, router);
  }
  return handleRequest(app, router, request, peerIp);
}
