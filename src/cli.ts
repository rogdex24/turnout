import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { HOST_POST_PATH } from "@turnout/contract/hostPost";
import { adminFilesFromEnv } from "./admin/files.js";
import { startAdmin } from "./admin/start.js";
import {
  APP_PREFIX,
  type AppContext,
  afterRestore,
  appResponse,
  ConfigError,
  countSiteView,
  createAppContext,
  hostPostResponse,
  OUTBOUND_PREFIX,
  outboundRedirect,
  RESTORE_MARKER_SUFFIX,
  SEARCH_LOG_PATH,
  searchLogResponse,
  siteFailure,
  startTicker,
} from "./app-api/index.js";
import { addMuteRule, countMuted, isMuteField, listMuteRules, MUTE_FIELDS, removeMuteRule } from "./curation/mute.js";
import { searchDueAds } from "./ingestion/ads.js";
import { nominatimGeocoder } from "./ingestion/geocode/nominatim.js";
import { runGeocode } from "./ingestion/geocode/runGeocode.js";
import { readDueAccounts } from "./ingestion/instagram.js";
import { importPlaces } from "./ingestion/placesImport.js";
import { failRun, runSync } from "./ingestion/sync.js";
import { migrate } from "./migrate.js";
import { openDb } from "./utils/openDb.js";
import { istCalendarDate, startOfDayIst } from "./utils/time.js";
import { isUuid } from "./utils/uuid.js";
import { analyticsFromEnv } from "./web/analytics.js";
import { appLinksFromEnv, rejectedAppLinkVars } from "./web/appLinks.js";
import { hostPostPage, siteResponse } from "./web/index.js";
import { buildMapAssets } from "./web/map/assets.js";
import { PLACE_PHOTO_PATH, placePhotoResponse } from "./web/placePhoto.js";

const DEFAULT_DB_PATH = path.join(process.cwd(), "data", "hydsocial.sqlite");

function readFlag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

/** Args that are not a flag or a flag's value, so --note "x" cannot leak into a rule value. */
function positionalArgs(args: string[]): string[] {
  const positional: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!; // i < args.length
    if (arg.startsWith("--")) {
      i += 1;
      continue;
    }
    positional.push(arg);
  }
  return positional;
}

/** Mute rules hide events from everything the site serves. Sync still ingests them. */
function runMute(dbPath: string, args: string[]): void {
  const [action, field, ...valueParts] = positionalArgs(args);
  const db = openDb(dbPath);
  try {
    migrate(db);

    if (!action || action === "list") {
      const rules = listMuteRules(db);
      if (rules.length === 0) {
        console.log("No mute rules. Everything ingested is served.");
        return;
      }
      for (const rule of rules) {
        const hidden = countMuted(db, rule.field, rule.value, new Date());
        console.log(
          `  ${rule.field}=${rule.value}  hides ${hidden} upcoming event${hidden === 1 ? "" : "s"}${rule.note ? `  (${rule.note})` : ""}`,
        );
      }
      return;
    }

    const value = valueParts.join(" ");
    if (!field || !isMuteField(field) || !value) {
      console.error(`Usage: mute ${action} <${MUTE_FIELDS.join("|")}> <value>`);
      process.exitCode = 1;
      return;
    }

    if (action === "add") {
      const hidden = countMuted(db, field, value, new Date());
      addMuteRule(db, field, value, readFlag(args, "--note"));
      console.log(`Muted ${field}="${value}". ${hidden} upcoming event${hidden === 1 ? "" : "s"} will stop being served.`);
      return;
    }
    if (action === "remove") {
      console.log(
        removeMuteRule(db, field, value)
          ? `Unmuted ${field}="${value}". Its events are served again; no re-sync needed.`
          : `No rule matched ${field}="${value}".`,
      );
      return;
    }
    console.error(`Unknown mute action "${action}". Expected list, add or remove.`);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

async function runGeocodeCommand(dbPath: string, args: string[]): Promise<void> {
  const db = openDb(dbPath);
  try {
    migrate(db);
    const limit = readFlag(args, "--limit");
    const dryRun = args.includes("--dry-run");
    const result = await runGeocode({
      db,
      geocoders: [nominatimGeocoder()],
      limit: limit ? Number(limit) : undefined,
      dryRun,
      log: console.log,
    });
    console.log(
      `${dryRun ? "Dry run: " : ""}considered=${result.considered} resolved=${result.resolved} failed=${result.failed} unchanged=${result.unchanged}`,
    );
  } finally {
    db.close();
  }
}

const PLACES_FILE = "content/places/hyderabad.json";

/** Makes and updates drafts of places. The photos go to the store the app and the admin use (OBJECT_STORE, FILES_DIR, S3_*). */
async function runPlacesImport(dbPath: string, args: string[]): Promise<void> {
  const file = positionalArgs(args)[0] ?? PLACES_FILE;
  const files = adminFilesFromEnv(process.env);
  if (files === null) {
    console.error("There is no object store to put the photos in: check OBJECT_STORE and the S3_* settings.");
    process.exitCode = 1;
    return;
  }
  const db = openDb(dbPath);
  try {
    migrate(db);
    const { created, updated, skipped, withoutPhoto } = await importPlaces({
      db,
      store: files.store,
      content: JSON.parse(fs.readFileSync(file, "utf8")),
      now: () => new Date(),
      log: console.log,
    });
    console.log(`Drafts from ${file}: created=${created} updated=${updated} skipped=${skipped} without_photo=${withoutPhoto}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

/**
 * Reads the new posts of the hosts' Instagram accounts, then the ads that name Hyderabad, into the admin's To review page. Meant for a
 * timer, once a day. How it ends is about the accounts alone, and about the ads with `--ads-only`, which pays for no account.
 */
async function runReadPosts(dbPath: string, adsOnly: boolean): Promise<void> {
  const token = process.env.TREG_TOKEN?.trim();
  if (!token) {
    console.log("TREG_TOKEN is not set, so no Instagram account was read and no ad was searched.");
    return;
  }
  const db = openDb(dbPath);
  try {
    migrate(db);
    const reader = { db, token, fetch, now: () => new Date() };
    // One that breaks, on a locked database for one, does not take the other with it.
    const run = async (step: typeof searchDueAds) => {
      try {
        return (await step(reader, console.log)).ok;
      } catch (error) {
        console.error(error instanceof Error ? error.message : error);
        return false;
      }
    };
    const accountsOk = adsOnly || (await run(readDueAccounts));
    const adsOk = await run(searchDueAds);
    if (!(adsOnly ? adsOk : accountsOk)) process.exitCode = 1;
  } finally {
    db.close();
  }
}

const COMMANDS = ["sync", "serve", "mute", "geocode", "admin", "places-import", "read-posts"];

async function main(): Promise<void> {
  const [, , command, ...rest] = process.argv;
  if (command === undefined || !COMMANDS.includes(command)) {
    console.error(
      "Usage: bun run src/cli.ts <sync|serve|mute|geocode|admin|places-import|read-posts> [--db <path>] [--port <port>] [--sources communitie,district,allevents,luma,meraevents,bookmyshow,growezy,lamakaan] [--run-id <uuid>] [--no-ticker] [--ads-only]",
    );
    console.error(`       mute list | mute add <${MUTE_FIELDS.join("|")}> <value> [--note <text>] | mute remove <field> <value>`);
    console.error(`       places-import [file, ${PLACES_FILE} when left out]`);
    process.exitCode = 1;
    return;
  }

  const dbPath = readFlag(rest, "--db") ?? DEFAULT_DB_PATH;
  // Only the app makes production's database, because its unit restores the backup first (deploy/prestart.sh). An empty file made by
  // another command would stop that restore and be backed up over the real one.
  if (command !== "serve" && process.env.TURNOUT_ENV === "production" && !fs.existsSync(dbPath)) {
    console.error(`No database at ${dbPath}. Start turnout@production first: it restores the backup.`);
    process.exitCode = 1;
    return;
  }
  if (command === "mute") {
    runMute(dbPath, rest);
    return;
  }
  if (command === "geocode") {
    await runGeocodeCommand(dbPath, rest);
    return;
  }
  if (command === "places-import") {
    await runPlacesImport(dbPath, rest);
    return;
  }
  if (command === "read-posts") {
    await runReadPosts(dbPath, rest.includes("--ads-only"));
    return;
  }
  if (command === "admin") {
    const port = Number(readFlag(rest, "--port") ?? 3001);
    // Same as serve: the panel opens the file read-only, so bring the schema up first.
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const migrator = openDb(dbPath);
    migrate(migrator);
    migrator.close();
    try {
      const { server } = startAdmin({ dbPath, port, env: process.env });
      console.log(`Admin panel for ${dbPath} at http://${server.hostname}:${server.port}`);
    } catch (error) {
      console.error(String(error instanceof Error ? error.message : error));
      process.exitCode = 1;
    }
    return;
  }
  if (command === "serve") {
    const port = Number(readFlag(rest, "--port") ?? 3000);
    // Bring the schema up to date on a writable handle first. The site reads through a read-only
    // handle, so without this an existing database is missing any table a newer build introduced
    // and every query against it fails.
    const migrator = openDb(dbPath);
    migrate(migrator);
    migrator.close();
    await buildMapAssets();
    const siteDb = openDb(dbPath, { readonly: true });
    // The app API is the one writer in this process; it gets its own handle (WAL, busy_timeout, foreign keys).
    let app: AppContext;
    try {
      app = await createAppContext({ db: openDb(dbPath), env: process.env, requireEnv: true });
    } catch (error) {
      if (!(error instanceof ConfigError)) throw error;
      console.error(error.message);
      process.exitCode = 1;
      return;
    }
    if (app.config.ephemeral.length > 0) {
      console.warn(`Not set, so random for this run (sessions end at a restart): ${app.config.ephemeral.join(", ")}`);
    }
    const appLinks = appLinksFromEnv(process.env);
    const analytics = analyticsFromEnv(process.env);
    const rejectedLinks = rejectedAppLinkVars(process.env);
    if (rejectedLinks.length > 0) {
      console.warn(`Ignored a malformed value, so app link files may be 404: ${rejectedLinks.join(", ")}`);
    }
    // The database came back from the replica (deploy/prestart.sh): line it up with the world before answering anyone.
    const restored = `${dbPath}${RESTORE_MARKER_SUFFIX}`;
    if (fs.existsSync(restored)) {
      console.warn(`Restored from a backup; after the restore: ${JSON.stringify(await afterRestore(app))}`);
      fs.rmSync(restored);
    }
    const stopTicker = rest.includes("--no-ticker") ? undefined : startTicker(app);
    const server = Bun.serve({
      port,
      // A photo is at most 10 MB; the app API refuses bigger ones itself, and this stops a bigger body being buffered at all.
      maxRequestBodySize: 12 * 1024 * 1024,
      // iOS reuses an idle connection and does not retry a POST or PATCH when the server closed it first (error -1005).
      // Bun closes after 10 s by default; 255 s is its maximum (CI run 41083720068 lost a settings PATCH this way).
      idleTimeout: 255,
      fetch: (request, bunServer) => {
        // A Host header that is missing or malformed gives no address. That is the caller's mistake, so nobody is alerted.
        if (!URL.canParse(request.url)) return new Response("Bad request", { status: 400 });
        const { pathname } = new URL(request.url);
        const peerIp = bunServer.requestIP(request)?.address ?? null;
        if (pathname.startsWith(APP_PREFIX)) return appResponse(app, request, peerIp);
        // Booking links record a click, so they take the writable handle the site does not have.
        if (pathname.startsWith(OUTBOUND_PREFIX)) return outboundRedirect(app, request, peerIp);
        // Pictures of places come from the object store, which the site has no handle on.
        if (pathname.startsWith(PLACE_PHOTO_PATH)) return placePhotoResponse(app.store, request);
        // What a host sends is written, so it takes that handle too, and the site draws the page.
        if (pathname === HOST_POST_PATH || pathname.startsWith(`${HOST_POST_PATH}/`))
          return hostPostResponse(app, request, peerIp, (view, status) =>
            hostPostPage(siteDb, request, view, status, app.now, app.config.grievance),
          );
        if (pathname === SEARCH_LOG_PATH) return searchLogResponse(app, request, peerIp);
        return siteResponse(siteDb, request, app.now, {
          grievance: app.config.grievance,
          appLinks,
          analytics,
          onView: (kind, id) => countSiteView(app, request, peerIp, kind, id),
        });
      },
      error: (error) => siteFailure(app, error),
    });
    process.once("SIGTERM", () => {
      stopTicker?.();
      server.stop();
    });
    console.log(`Serving ${dbPath} at http://localhost:${port}`);
    return;
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = openDb(dbPath);
  migrate(db);

  const sourcesFlag = readFlag(rest, "--sources");
  const sources = sourcesFlag
    ? sourcesFlag
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const runId = readFlag(rest, "--run-id") ?? randomUUID();
  if (!isUuid(runId)) {
    console.error("--run-id must be a uuid");
    process.exitCode = 1;
    db.close();
    return;
  }

  // systemd stops a run that takes too long, and a restart of the admin stops the ones it started.
  process.once("SIGTERM", () => {
    try {
      failRun(db, runId, "stopped by SIGTERM", new Date());
    } finally {
      process.exit(143);
    }
  });

  try {
    const result = await runSync({ db, sources, runId, dataDir: path.dirname(path.resolve(dbPath)) });
    console.log(
      `Sync complete: fetched=${result.fetched} created=${result.created} updated=${result.updated} delisted=${result.delisted} runId=${result.runId}`,
    );
    if (Object.keys(result.sourceErrors).length) {
      console.error("Source errors:", result.sourceErrors);
    }
    if (result.state === "failed") process.exitCode = 1;
    const today = startOfDayIst(istCalendarDate(new Date()));
    const row = db.prepare("SELECT COUNT(*) AS count FROM event WHERE state = 'active' AND starts_at >= ?").get(today) as {
      count: number;
    };
    const bySource = db
      .prepare(
        "SELECT source, COUNT(*) AS count FROM event_summary WHERE state = 'active' AND starts_at >= ? GROUP BY source ORDER BY source",
      )
      .all(today) as { source: string; count: number }[];
    console.log(`Upcoming events in ${dbPath}: ${row.count}`);
    for (const entry of bySource) console.log(`  ${entry.source}: ${entry.count}`);
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error("Sync failed:", error);
  process.exitCode = 1;
});
