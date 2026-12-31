import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { migrate } from "../src/migrate.js";
import { setEventSaved } from "../src/social/activity.js";
import { seedMember, seedShow } from "./helpers/socialFixture.js";

/** Runs the real `admin` command in a child: the UI bundler reads the project's tsconfig, which a test runner process does not. */
async function launch(env: Record<string, string>, seed?: (db: Database) => Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "admin-start-"));
  const dbPath = path.join(dir, "db.sqlite");
  const db = new Database(dbPath, { create: true, strict: true });
  migrate(db);
  const seeded = seed?.(db);
  db.close();

  const port = 40000 + Math.floor(Math.random() * 20000);
  const child = Bun.spawn(["bun", "run", "src/cli.ts", "admin", "--db", dbPath, "--port", String(port)], {
    env: { ...process.env, ...env, ...seeded },
    stdout: "ignore",
    stderr: "pipe",
  });
  return { port, child, stop: () => child.kill() };
}

async function ready(port: number, host = "127.0.0.1"): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    try {
      await fetch(`http://${host}:${port}/api/sources`);
      return;
    } catch {
      await Bun.sleep(100);
    }
  }
  throw new Error("admin did not start");
}

test("the panel binds to loopback by default and serves the page shell and API", async () => {
  const { port, stop } = await launch({});
  try {
    await ready(port);
    const base = `http://127.0.0.1:${port}`;
    const page = await fetch(`${base}/runs`);
    expect(page.status).toBe(200);
    // No other site can put the panel in a frame under a button of its own.
    expect(page.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(page.headers.get("x-frame-options")).toBe("DENY");
    const html = await page.text();
    expect(html).toContain("<title>hydsocial admin</title>");
    const script = html.match(/src="([^"]+\.js)"/)?.[1];
    expect(script).toBeDefined();
    const bundle = await fetch(new URL(script!, base));
    expect(bundle.status).toBe(200);
    expect(await bundle.text()).toContain("New run"); // the app compiled, not an error stub
    expect((await fetch(`${base}/api/sources`)).status).toBe(200);
    // Every page in the sidebar opens from its own address too, not only by a click.
    const sidebar = [...fs.readFileSync("src/admin/ui/App.tsx", "utf8").matchAll(/\{ to: "([^"]+)"/g)].map((match) => match[1]);
    expect(sidebar).toContain("/numbers");
    expect(sidebar).toContain("/leads");
    // Together, because the server builds the bundle again for every page it is asked for.
    const statuses = await Promise.all(
      [...sidebar, "/numbers/some-host"].map(async (page) => [page, (await fetch(`${base}${page}`)).status]),
    );
    expect(statuses.filter(([, status]) => status !== 200)).toEqual([]);
    expect((await fetch(`${base}/nowhere`)).status).toBe(404);
  } finally {
    stop();
  }
}, 30_000);

test("the numbers leave out the members in STATS_EXCLUDED_MEMBERS", async () => {
  const { port, stop } = await launch({}, (db) => {
    const now = new Date();
    seedShow(db, { id: "ev-1", startsAt: now.toISOString() });
    const [ours, asha] = [0, 1].map((phoneIndex) => seedMember(db, now, { phoneIndex })) as [string, string];
    for (const member of [ours, asha]) setEventSaved(db, member, "ev-1", true, now);
    return { STATS_EXCLUDED_MEMBERS: ` ${ours},` };
  });
  try {
    await ready(port);
    expect(await (await fetch(`http://127.0.0.1:${port}/api/numbers`)).json()).toMatchObject({ saves: 1 });
  } finally {
    stop();
  }
}, 30_000);

test("with a token set, the page shell and its assets need it too, not only the API", async () => {
  const { port, stop } = await launch({ ADMIN_HOST: "localhost", ADMIN_TOKEN: "tok" });
  try {
    await ready(port, "localhost");
    const base = `http://localhost:${port}`;
    const auth = { authorization: "Bearer tok" };
    const html = await (await fetch(`${base}/runs`, { headers: auth })).text();
    const script = html.match(/src="([^"]+\.js)"/)![1]!;
    for (const target of ["/runs", new URL(script, base).pathname, "/api/sources"]) {
      expect((await fetch(`${base}${target}`)).status).toBe(401);
      expect((await fetch(`${base}${target}`, { headers: { authorization: "Bearer wrong" } })).status).toBe(401);
      expect((await fetch(`${base}${target}`, { headers: auth })).status).toBe(200);
    }
  } finally {
    stop();
  }
}, 30_000);

test("a non-loopback host without a token refuses to start", async () => {
  const { child } = await launch({ ADMIN_HOST: "0.0.0.0", ADMIN_TOKEN: "" });
  expect(await child.exited).toBe(1);
  expect(await new Response(child.stderr).text()).toContain("ADMIN_TOKEN");
}, 30_000);

test("a path that names another host is refused, never fetched and served as the panel", async () => {
  let reached = false;
  const elsewhere = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => {
      reached = true;
      return new Response("<script>steal()</script>", { headers: { "content-type": "text/html" } });
    },
  });
  const { port, stop } = await launch({});
  try {
    await ready(port);
    // A raw request: Bun's fetch collapses the leading "//", which a browser keeps.
    const reply = await new Promise<string>((resolve) => {
      let text = "";
      void Bun.connect({
        hostname: "127.0.0.1",
        port,
        socket: {
          open: (socket) => {
            socket.write(`GET //127.0.0.1:${elsewhere.port}/x HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`);
          },
          data: (_socket, chunk) => {
            text += chunk.toString();
          },
          close: () => resolve(text),
        },
      });
    });
    expect(reply.split("\r\n")[0]).toContain("404");
    expect(reply).not.toContain("steal()");
    expect(reached).toBe(false);
  } finally {
    stop();
    elsewhere.stop(true);
  }
}, 30_000);
