import { z } from "zod";
import { isApiError } from "../model/apiError";
import { buildUrl, createApiClient, type SessionPort } from "./client";
import { createConnectivity } from "./connectivity";
import { json, scriptedTransport } from "./testing";

const schema = z.object({ ok: z.boolean() });

function session(overrides: Partial<SessionPort> = {}): SessionPort & { state: { signedOut: number } } {
  const state = { signedOut: 0 };
  return {
    accessToken: async () => "tok-1",
    refreshAfterUnauthorised: async () => "tok-2",
    signOut: async () => {
      state.signedOut += 1;
    },
    endings: () => state.signedOut,
    ...overrides,
    state,
  };
}

function setup(replies: Parameters<typeof scriptedTransport>[0], port: SessionPort = session()) {
  const { transport, calls } = scriptedTransport(replies);
  const connectivity = createConnectivity();
  const client = createApiClient({ origin: "https://api.example.com/", session: port, connectivity, transport });
  return { client, calls, connectivity };
}

test("builds app and origin urls with an encoded query", () => {
  expect(buildUrl("https://api.example.com/", "app", "/me")).toBe("https://api.example.com/api/app/v1/me");
  expect(buildUrl("https://api.example.com", "origin", "/api/events", { q: "a b", page: 2, skip: undefined })).toBe(
    "https://api.example.com/api/events?q=a%20b&page=2",
  );
});

test("asks for a fresh answer that is not kept, so the platform HTTP cache cannot answer for the server or write the address to disk", async () => {
  const { client, calls } = setup([json(200, { ok: true })]);
  await client.request({ root: "origin", path: "/api/events", schema, auth: false });
  expect(calls[0]?.headers["cache-control"]).toBe("no-cache, no-store");
});

test("sends the bearer token and parses the answer", async () => {
  const { client, calls } = setup([json(200, { ok: true })]);
  await expect(client.request({ path: "/me", schema })).resolves.toEqual({ ok: true });
  expect(calls[0]?.headers.authorization).toBe("Bearer tok-1");
  expect(calls[0]?.url).toBe("https://api.example.com/api/app/v1/me");
});

test("public routes send no token and never ask the session for one", async () => {
  const accessToken = jest.fn(async () => "tok-1");
  const { client, calls } = setup([json(200, { ok: true })], session({ accessToken }));
  await client.request({ path: "/config", auth: false, schema });
  expect(accessToken).not.toHaveBeenCalled();
  expect(calls[0]?.headers.authorization).toBeUndefined();
});

test("a JSON body sets the content type and idempotency headers pass through", async () => {
  const { client, calls } = setup([json(200, { ok: true })]);
  await client.request({ method: "POST", path: "/x", body: { a: 1 }, headers: { "idempotency-key": "k1" }, schema });
  expect(calls[0]?.body).toBe('{"a":1}');
  expect(calls[0]?.headers["content-type"]).toBe("application/json");
  expect(calls[0]?.headers["idempotency-key"]).toBe("k1");
});

test("a response that does not match the schema is a server error", async () => {
  const { client } = setup([json(200, { ok: "yes" })]);
  const error = await client.request({ path: "/me", schema }).catch((e: unknown) => e);
  expect(isApiError(error) && error.kind).toBe("server");
  expect(isApiError(error) && error.code).toBe("bad_response");
});

test("each status maps to one error kind", async () => {
  const cases: [number, string][] = [
    [400, "validation"],
    [403, "forbidden"],
    [404, "not_found"],
    [429, "rate_limited"],
    [503, "server"],
  ];
  for (const [status, kind] of cases) {
    const { client } = setup([json(status, { error: { code: "x", message: "m" } })]);
    const error = await client.request({ path: "/me", schema }).catch((e: unknown) => e);
    expect(isApiError(error) && error.kind).toBe(kind);
  }
});

test("a dead network is offline and flips the connectivity flag, and any answer flips it back", async () => {
  const { client, connectivity } = setup([new TypeError("Network request failed"), json(200, { ok: true })]);
  const error = await client.request({ path: "/me", schema }).catch((e: unknown) => e);
  expect(isApiError(error) && error.kind).toBe("offline");
  expect(connectivity.isOffline()).toBe(true);
  await client.request({ path: "/me", schema });
  expect(connectivity.isOffline()).toBe(false);
});

test("a 401 refreshes once and retries with the new token", async () => {
  const refreshAfterUnauthorised = jest.fn(async () => "tok-2");
  const { client, calls } = setup([json(401, {}), json(200, { ok: true })], session({ refreshAfterUnauthorised }));
  await expect(client.request({ path: "/me", schema })).resolves.toEqual({ ok: true });
  expect(refreshAfterUnauthorised).toHaveBeenCalledWith("tok-1");
  expect(calls.map((c) => c.headers.authorization)).toEqual(["Bearer tok-1", "Bearer tok-2"]);
});

test("a second 401 signs the person out and fails as unauthorised", async () => {
  const port = session();
  const { client, calls } = setup([json(401, {}), json(401, {})], port);
  const error = await client.request({ path: "/me", schema }).catch((e: unknown) => e);
  expect(isApiError(error) && error.kind).toBe("unauthorised");
  expect(port.state.signedOut).toBe(1);
  expect(calls).toHaveLength(2);
});

test("a 401 when the refresh was refused stops without a second request", async () => {
  const { client, calls } = setup([json(401, {})], session({ refreshAfterUnauthorised: async () => null }));
  const error = await client.request({ path: "/me", schema }).catch((e: unknown) => e);
  expect(isApiError(error) && error.kind).toBe("unauthorised");
  expect(calls).toHaveLength(1);
});

test.each([
  ["while the token is awaited", "token", 0],
  ["while the answer is awaited", "answer", 1],
  ["while a 401 is refreshed", "refresh", 1],
  ["while the second try is awaited", "retry", 2],
])("a session that ended %s stops the request there, and signs nobody out", async (_name, during, sent) => {
  const port = session();
  // The next person is signed in by the time each wait is over, so the fake session has a token to give.
  const end = (at: string) => {
    if (at === during) port.state.signedOut += 1;
  };
  port.accessToken = async () => {
    end("token");
    return "tok-1";
  };
  port.refreshAfterUnauthorised = async () => {
    end("refresh");
    return "tok-2";
  };
  const reply = (at: string, status: number) => () => {
    end(at);
    return json(status, { ok: true });
  };
  const { client, calls } = setup([reply("answer", during === "answer" ? 200 : 401), reply("retry", 401)], port);
  await expect(client.request({ method: "PUT", path: "/x", body: { a: 1 }, schema })).rejects.toMatchObject({ kind: "unauthorised" });
  expect(calls).toHaveLength(sent);
  expect(port.state.signedOut).toBe(1);
});

test("a request that gets no answer after its session ended is not offline but over, so nobody tries it again", async () => {
  const port = session();
  const { client } = setup(
    [
      () => {
        port.state.signedOut += 1;
        return new TypeError("Network request failed");
      },
    ],
    port,
  );
  await expect(client.request({ method: "PUT", path: "/x", schema })).rejects.toMatchObject({ kind: "unauthorised" });
});

test("a public call goes on when a session ends", async () => {
  const port = session();
  const { client } = setup(
    [
      () => {
        port.state.signedOut += 1;
        return json(200, { ok: true });
      },
    ],
    port,
  );
  await expect(client.request({ path: "/config", auth: false, schema })).resolves.toEqual({ ok: true });
});

test("signed out means unauthorised before any request", async () => {
  const { client, calls } = setup([], session({ accessToken: async () => null }));
  const error = await client.request({ path: "/me", schema }).catch((e: unknown) => e);
  expect(isApiError(error) && error.kind).toBe("unauthorised");
  expect(calls).toHaveLength(0);
});

test("rate limited carries Retry-After", async () => {
  const { client } = setup([json(429, { error: { code: "rate_limited", message: "m" } }, "42")]);
  const error = await client.request({ path: "/me", schema }).catch((e: unknown) => e);
  expect(isApiError(error) && error.retryAfterSeconds).toBe(42);
});

test("asks whether it may still send right before each send, after every wait for a token", async () => {
  let may = true;
  const maySend = async () => may;
  const slow = session({
    accessToken: async () => {
      may = false;
      return "tok-1";
    },
  });
  const first = setup([json(200, { ok: true })], slow);
  await expect(first.client.request({ path: "/me/location", schema, maySend })).rejects.toThrow();
  expect(first.calls).toHaveLength(0);

  may = true;
  const refreshed = session({
    refreshAfterUnauthorised: async () => {
      may = false;
      return "tok-2";
    },
  });
  const second = setup([json(401, {}), json(200, { ok: true })], refreshed);
  await expect(second.client.request({ path: "/me/location", schema, maySend })).rejects.toThrow();
  expect(second.calls).toHaveLength(1);
});
