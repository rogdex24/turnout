import { createHash } from "node:crypto";
import { ERROR_CODES, type ErrorCode } from "@turnout/contract/app/errors";
import type { z } from "zod";
import { requireMember } from "./auth.js";
import type { AppContext, Method, RequestContext, Route } from "./context.js";
import { AppError, type ErrorExtra, invalidRequest, notFound } from "./errors.js";

/** Every app API path starts with this. */
export const API_BASE = "/api/app/v1";

/** The most a JSON body may hold. Photos use their own, larger limit. */
export const MAX_JSON_BYTES = 16 * 1024;

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  // Everything here is about one person: no shared cache keeps it.
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
};

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...headers } });
}

export function ok(body: unknown, headers: Record<string, string> = {}): Response {
  return json(200, body, headers);
}

export function errorBody(
  code: ErrorCode,
  message: string,
  extra: ErrorExtra = {},
): { error: { code: ErrorCode; message: string } & ErrorExtra } {
  return { error: { code, message, ...extra } };
}

export function errorResponse(error: AppError): Response {
  return json(error.status, errorBody(error.code, error.message, error.extra), error.headers);
}

/** `Retry-After` whole seconds, at least 1. */
export function retryAfter(seconds: number): Record<string, string> {
  return { "retry-after": String(Math.max(1, Math.ceil(seconds))) };
}

/**
 * Reads a request body up to `maxBytes`. A `Content-Length` over the limit is refused before reading anything; a body with no
 * length (or a wrong one) is counted as it arrives and the read is cancelled the moment it passes the limit, so a huge upload never
 * sits in memory.
 */
export async function readBytes(request: Request, maxBytes: number, code: ErrorCode = "payload_too_large"): Promise<Uint8Array> {
  const tooLarge = (): AppError => new AppError(413, code, `the body is larger than ${maxBytes} bytes`);
  const declared = request.headers.get("content-length");
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > maxBytes) throw tooLarge();
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}

const KNOWN_CODES: ReadonlySet<string> = new Set(ERROR_CODES);

const CODE_MESSAGES: Partial<Record<ErrorCode, string>> = {
  women_only: "women-only groups are for women and non-binary people",
};

/** A failed parse as a 400. The text says which field and what is wrong; it never repeats the value. */
export function validationError(error: z.ZodError): AppError {
  const issue = error.issues[0];
  if (issue === undefined) return invalidRequest("the request is not valid");
  if (KNOWN_CODES.has(issue.message)) {
    const code = issue.message as ErrorCode;
    return new AppError(400, code, CODE_MESSAGES[code] ?? "the request is not valid");
  }
  if (issue.code === "unrecognized_keys") return invalidRequest(`${issue.keys[0] ?? "body"}: unknown field`);
  const path = issue.path.map(String).join(".");
  return invalidRequest(path ? `${path}: ${issue.message}` : issue.message);
}

/** The JSON body of a request, checked against a contract schema. */
export async function parseBody<S extends z.ZodType>(request: Request, schema: S, maxBytes = MAX_JSON_BYTES): Promise<z.output<S>> {
  const bytes = await readBytes(request, maxBytes);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw invalidRequest("the body must be JSON");
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

/** The body of a request that needs none: nothing at all is fine, and so is `{}`. Anything else is refused. */
export async function parseEmptyBody<S extends z.ZodType>(request: Request, schema: S): Promise<void> {
  const bytes = await readBytes(request, 256);
  if (bytes.length === 0) return;
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw invalidRequest("the body must be empty or JSON");
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw validationError(parsed.error);
}

export function parseQuery<S extends z.ZodType>(url: URL, schema: S): z.output<S> {
  const parsed = schema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

/** 127.0.0.0/8 and ::1, also as an IPv4-mapped IPv6 address. */
const LOOPBACK_PEER = /^(::ffff:)?127(\.\d{1,3}){3}$|^::1$/i;

/**
 * The caller's address for the limits. The configured header holds it only when the socket's peer is our own proxy (loopback, or an
 * address in `trustedPeers`); `x-forwarded-for` can list several, and the last entry is the one that proxy added. Any other peer
 * could write the header itself, so its own address is used.
 */
export function clientIp(request: Request, header: string | null, peerIp: string | null, trustedPeers: readonly string[] = []): string {
  const fromProxy = peerIp !== null && (LOOPBACK_PEER.test(peerIp) || trustedPeers.includes(peerIp));
  if (header !== null && fromProxy) {
    const value = request.headers.get(header);
    if (value) {
      const last = value.split(",").at(-1)?.trim();
      if (last) return last;
    }
  }
  return peerIp ?? "unknown";
}

/** The address the limits count by. One IPv6 customer has a whole /64 to pick addresses from, so that is one. */
export function limitAddress(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head, tail] = ip.split("::").map((side) => side.split(":").filter(Boolean)) as [string[], string[]?];
  const groups = tail === undefined ? head : [...head, ...Array<string>(8 - head.length - tail.length).fill("0"), ...tail];
  return groups.slice(0, 4).join(":");
}

/**
 * Routes whose log line names no member, because they write a row that must not lead back to one and has a time on it: a search holds
 * its hour, and a booking click keeps the exact time after the account it belonged to is erased.
 */
const NO_MEMBER_IN_LOG: ReadonlySet<string> = new Set(["/stats", "/events/:eventId/click"]);

function memberHash(memberId: string): string {
  return createHash("sha256").update(memberId).digest("hex").slice(0, 12);
}

interface CompiledRoute {
  route: Route;
  parts: string[];
  wildcard: boolean;
}

export interface Router {
  find(
    method: string,
    path: string,
  ): { kind: "match"; route: Route; params: Record<string, string> } | { kind: "method"; allow: Method[] } | { kind: "none" };
}

/** Turns patterns like `/auth/otp/:challengeId` and `/files/*` into a lookup. */
export function createRouter(routes: readonly Route[]): Router {
  const compiled: CompiledRoute[] = routes.map((route) => {
    const parts = route.pattern.split("/").filter(Boolean);
    const wildcard = parts.at(-1) === "*";
    return { route, parts: wildcard ? parts.slice(0, -1) : parts, wildcard };
  });
  return {
    find(method, path) {
      const segments = path.split("/").filter(Boolean);
      const allow: Method[] = [];
      for (const entry of compiled) {
        const params: Record<string, string> = {};
        const fits = entry.wildcard ? segments.length > entry.parts.length : segments.length === entry.parts.length;
        if (!fits) continue;
        const same = entry.parts.every((part, index) => {
          const segment = segments[index] as string;
          if (part.startsWith(":")) {
            params[part.slice(1)] = segment;
            return true;
          }
          return part === segment;
        });
        if (!same) continue;
        if (entry.wildcard) params.rest = segments.slice(entry.parts.length).join("/");
        if (entry.route.method === method) return { kind: "match", route: entry.route, params };
        allow.push(entry.route.method);
      }
      return allow.length > 0 ? { kind: "method", allow: [...new Set(allow)] } : { kind: "none" };
    },
  };
}

/** SQLite's error code (`SQLITE_BUSY`) when `error` came from bun:sqlite, else undefined. Codes only, never the message. */
export function sqliteCode(error: unknown): string | undefined {
  if (!(error instanceof Error) || error.name !== "SQLiteError") return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^SQLITE_[A-Z_]+$/.test(code) ? code : undefined;
}

/**
 * The first three places of our own in an error's stack, like `passportOf src/social/reviews.ts:120:9`. The message is cut out first: it can
 * hold a member's data, and a line of it could look like one of these.
 */
export function failedAt(error: unknown): string[] | undefined {
  if (!(error instanceof Error) || error.stack === undefined) return undefined;
  const places = error.stack
    .replace(error.message, "")
    .split("\n")
    .flatMap((line) => {
      const [, name, place] = /^\s*at (?:(.*?) \()?(?:[^()]*\/)?(src\/[^()]+:\d+:\d+)\)?$/.exec(line) ?? [];
      return place === undefined || line.includes("node_modules") ? [] : [name ? `${name} ${place}` : place];
    });
  return places.length === 0 ? undefined : places.slice(0, 3);
}

/** Another connection held the database past `busy_timeout`. SQLITE_BUSY_SNAPSHOT counts too: a read-then-write transaction it overtook. */
export const isBusy = (code: string | undefined): boolean => code !== undefined && /^SQLITE_(BUSY|LOCKED)(_|$)/.test(code);

/** An error class and SQLite's code for an alert or a log, never the message. */
export function describeFailure(name: string, code: string | undefined): string {
  return code === undefined ? name : `${name} (${code})`;
}

/** A caller's own request id is kept when it is short and plain, so it can be followed across systems; anything else is replaced. */
const REQUEST_ID = /^[A-Za-z0-9._:-]{8,64}$/;

/** How long a client is told to wait when the database was busy past `busy_timeout`. */
export const BUSY_RETRY_SECONDS = 2;

/**
 * The whole request path: find the route, check the member, run the handler, turn a thrown AppError into the error body, and
 * write one log line (request id, method, route pattern, status, duration, member hash, and for a database failure SQLite's
 * code). A database still busy after `busy_timeout` is a 503 with `Retry-After`, since trying again is the fix. Anything else
 * unexpected is a 500 with no detail, and raises an operator alert (one per route an hour). Every answer carries the request id in `X-Request-Id`.
 */
export async function handleRequest(app: AppContext, router: Router, request: Request, peerIp: string | null): Promise<Response> {
  const started = performance.now();
  const now = app.now();
  const inbound = request.headers.get("x-request-id");
  const requestId = inbound !== null && REQUEST_ID.test(inbound) ? inbound : crypto.randomUUID();
  let response: Response;
  let route = "(unmatched)";
  let member: string | undefined;
  let failure: string | undefined;
  let code: string | undefined;
  let where: string[] | undefined;
  try {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${API_BASE}/`)) throw notFound();
    const found = router.find(request.method, url.pathname.slice(API_BASE.length));
    if (found.kind === "none") throw notFound();
    if (found.kind === "method") throw new AppError(405, "method_not_allowed", "method not allowed", { allow: found.allow.join(", ") });
    route = found.route.pattern;
    const context: RequestContext = {
      app,
      request,
      url,
      params: found.params,
      ip: limitAddress(clientIp(request, app.config.trustProxyHeader, peerIp, app.config.trustedProxies)),
      member: null,
      allowSuspended: found.route.allowSuspended === true,
      now,
    };
    if (found.route.auth === "member") {
      context.member = await requireMember(context);
      if (!NO_MEMBER_IN_LOG.has(route)) member = memberHash(context.member.member.id);
    }
    response = await found.route.handler(context);
  } catch (error) {
    if (error instanceof AppError) {
      response = errorResponse(error);
    } else {
      failure = error instanceof Error ? error.name : "unknown";
      code = sqliteCode(error);
      where = failedAt(error);
      response = isBusy(code)
        ? errorResponse(new AppError(503, "server_error", "the server is busy, try again", retryAfter(BUSY_RETRY_SECONDS)))
        : errorResponse(new AppError(500, "server_error", "something went wrong"));
      // Only the route pattern, the request id, the error class and SQLite's code: never a body, a member or the message.
      if (response.status === 500)
        await app.alerts.notify(`server_error ${route}`, `request ${requestId} failed with ${describeFailure(failure, code)}`);
    }
  }
  response = withHeader(response, "x-request-id", requestId);
  app.log({
    at: now.toISOString(),
    requestId,
    method: request.method,
    route,
    status: response.status,
    ms: Math.round(performance.now() - started),
    member,
    error: failure,
    code,
    where,
  });
  return response;
}

/** Sets a header, copying the response when its headers are immutable (a redirect, a fetched response). */
function withHeader(response: Response, name: string, value: string): Response {
  try {
    response.headers.set(name, value);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    copy.headers.set(name, value);
    return copy;
  }
}
