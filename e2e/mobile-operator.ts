/**
 * The operator's side of the Maestro flows, as a small test backend next to the seeded mobile server. The route needs the run's
 * test token in `x-staging-test-token`, the way `/__test/*` does.
 *
 *   POST /operator/network   { online }   turns the app's connection to the server off or on (e2e/mobile-gate.ts)
 *
 * The go-together routes (handles, tickets, crowds, the thread, the morning after) are on the tag `archive/go-together`.
 */
import { z } from "zod";

const TOKEN_HEADER = "x-staging-test-token";

const networkBody = z.strictObject({ online: z.boolean() });

export type Operator = { url: string; port: number; stop: () => void };

/** Serves the route above on `port`. */
export function startOperator(options: {
  token: string;
  port: number;
  /** Lets the app reach the server, or cuts it off. */
  setOnline: (online: boolean) => void;
}): Operator {
  // Loopback only: Maestro scripts on the host call these routes, the app never does.
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: options.port,
    async fetch(request) {
      const url = new URL(request.url);
      if (request.method !== "POST" || request.headers.get(TOKEN_HEADER) !== options.token || url.pathname !== "/operator/network")
        return new Response("not found", { status: 404 });
      const body = networkBody.safeParse(await request.json().catch(() => ({})));
      if (!body.success) return Response.json({ error: body.error.message }, { status: 400 });
      options.setOnline(body.data.online);
      return Response.json({ online: body.data.online });
    },
  });
  return {
    url: `http://localhost:${server.port}`,
    port: server.port as number,
    stop: () => server.stop(true),
  };
}
