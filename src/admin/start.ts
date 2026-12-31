import path from "node:path";
import { excludedMembers } from "../social/stats.js";
import { markSvg } from "../utils/brandMark.js";
import { openDb } from "../utils/openDb.js";
import { siteFromEnv } from "./editions.js";
import { adminFilesFromEnv } from "./files.js";
import { createRunStarter } from "./runs.js";
import { type AdminContext, apiResponse, guard, resolveBind } from "./server.js";
import { withThemeBoot } from "./themeBoot.js";
import index from "./ui/index.html";

/** Pages the client router handles; each serves the same HTML shell. */
const PAGES = [
  "/",
  "/runs",
  "/runs/:id",
  "/sources",
  "/events",
  "/review-queue",
  "/organisers",
  "/picks",
  "/places",
  "/mutes",
  "/accounts",
  "/accounts/:id",
  "/bans",
  "/notices",
  "/reels",
  "/reviews",
  "/leads",
  "/coming-alone",
  "/numbers",
  "/numbers/:id",
  "/searches",
];

export interface AdminOptions {
  dbPath: string;
  port: number;
  env: Record<string, string | undefined>;
}

/** The database must already be migrated: the admin reads `listable_event` and never owns the schema. */
export function startAdmin({ dbPath, port, env }: AdminOptions) {
  const bind = resolveBind(env);
  // Next to the database, where sync puts agent-runs/ (see ingestion/agent/agentSource.ts).
  const dataDir = path.dirname(path.resolve(dbPath));

  const read = openDb(dbPath, { readonly: true });
  // The only connection that writes: mute rules, and the operator's changes through social/operator.ts. It waits out a sync's write transaction instead of failing.
  const write = openDb(dbPath, { create: false });

  const context: AdminContext = {
    read,
    write,
    token: bind.token,
    files: adminFilesFromEnv(env),
    banPepper: env.BAN_PEPPER?.trim() || null,
    excludedMembers: excludedMembers(env),
    site: siteFromEnv(env),
    tregToken: env.TREG_TOKEN?.trim() || null,
    agentRunsDir: path.join(dataDir, "agent-runs"),
    startRun: createRunStarter({ db: read, dbPath: path.resolve(dbPath), logDir: path.join(dataDir, "admin-runs") }),
  };

  // Bun serves HTML bundles natively, ahead of any fetch handler, so a token check could
  // not cover them. The bundle lives on a private loopback port instead, and the public
  // server proxies to it only after the guard has passed, so every request is checked.
  const shell = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    // No HMR socket: the proxy below forwards plain requests only.
    development: { hmr: false, console: false },
    routes: Object.fromEntries(PAGES.map((page) => [page, index])),
    fetch: () => new Response("Not found", { status: 404 }),
  });

  const server = Bun.serve({
    hostname: bind.host,
    port,
    // Reading an Instagram account can take two tries of 20 s, and Bun closes a quiet connection after 10 s.
    idleTimeout: 60,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/")) return apiResponse(context, request);
      const denied = guard(request, bind.token);
      if (denied) return denied;
      if (url.pathname === "/favicon.svg")
        return new Response(markSvg(), {
          headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=86400" },
        });
      if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
      // identity: the inner response is already decoded, so a copied content-encoding would corrupt it.
      // A path like "//host/x" would resolve to another origin: only ever ask the shell.
      const target = new URL(url.pathname + url.search, shell.url);
      if (target.origin !== shell.url.origin) return new Response("Not found", { status: 404 });
      const inner = await fetch(target, {
        method: request.method,
        headers: { "accept-encoding": "identity" },
        redirect: "manual",
      });
      if (!inner.headers.get("content-type")?.includes("text/html")) return inner;
      const headers = new Headers(inner.headers);
      headers.delete("content-length");
      // Another site could lay this page unseen under its own button, and the click would pass as the operator's.
      headers.set("content-security-policy", "frame-ancestors 'none'");
      headers.set("x-frame-options", "DENY");
      return new Response(request.method === "HEAD" ? null : withThemeBoot(await inner.text()), { status: inner.status, headers });
    },
  });
  return { server, bind };
}
