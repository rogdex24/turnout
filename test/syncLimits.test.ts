import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRunStarter } from "../src/admin/runs.js";
import { SOURCE_ADAPTERS } from "../src/ingestion/sources/registry.js";
import type { SourceAdapter } from "../src/ingestion/sources/types.js";
import { runSync } from "../src/ingestion/sync.js";
import { migrate } from "../src/migrate.js";
import type { FetchLike } from "../src/utils/http.js";
import { openDb } from "../src/utils/openDb.js";
import { item } from "./adminHelpers.js";
import { memoryDb } from "./helpers.js";

/** A site that keeps us waiting in each way there is. */
const site = Bun.serve({
  port: 0,
  idleTimeout: 0,
  fetch(request) {
    const { pathname } = new URL(request.url);
    const body = (each: () => Promise<Uint8Array>) =>
      new Response(new ReadableStream({ pull: async (controller) => controller.enqueue(await each()) }));
    if (pathname.startsWith("/silent")) return new Promise(() => {});
    if (pathname === "/trickle") return body(() => Bun.sleep(20).then(() => new Uint8Array([32])));
    if (pathname === "/endless") return body(async () => new Uint8Array(64 * 1024));
    if (pathname.startsWith("/down")) return new Response("", { status: 500 });
    return new Response("fine", { status: 203, headers: { "x-kind": "test" } });
  },
});
afterAll(() => site.stop(true));

/** The status line of the answer to a request that fetch would not send. */
const firstLine = (port: number, request: string) =>
  new Promise<string>((resolve, reject) => {
    let answer = "";
    const socket = connect(port, "127.0.0.1", () => socket.write(request));
    socket
      .on("data", (chunk) => {
        answer += chunk;
      })
      .on("end", () => resolve(answer.split("\r\n")[0] ?? ""))
      .on("error", reject);
  });

const LIMITS = { requestMs: 250, totalMs: 700, maxBytes: 1024 * 1024 };
const source = (name: string, ask: (fetchImpl: FetchLike) => Promise<unknown>): SourceAdapter => ({
  name,
  async fetch({ fetchImpl }) {
    await ask(fetchImpl as FetchLike);
    return [item(name, { title: name, venueName: `Hall ${name}` })];
  },
});
const reads = (path: string) => async (fetchImpl: FetchLike) => (await fetchImpl(`${site.url}${path}`, {})).text();

describe("a site that keeps us waiting costs its own source and no other", () => {
  test("one that says nothing, one that sends a byte now and then, and one that never stops", async () => {
    const db = memoryDb();
    const started = performance.now();
    const adapters = [
      source("standup", reads("fine")),
      source("silent", reads("silent")),
      source("trickle", reads("trickle")),
      source("endless", reads("endless")),
      source("pottery", reads("fine")),
    ];
    const result = await runSync({ db, adapters, limits: LIMITS });
    expect(performance.now() - started).toBeLessThan(3000);
    expect(Object.keys(result.sourceErrors)).toEqual(["silent", "trickle", "endless"]);
    expect(result.sourceErrors.endless).toContain("over 1048576 bytes");
    expect(db.query("SELECT title FROM event ORDER BY title").all()).toEqual([{ title: "pottery" }, { title: "standup" }]);
    expect(result.state).toBe("success");
    // The admin can start another at once.
    const start = createRunStarter({
      db,
      dbPath: "x",
      logDir: tmpdir(),
      spawn: () => ({ exited: Promise.resolve() }),
      makeId: () => "next",
    });
    expect(start({ sources: ["luma"] }).runId).toBe("next");
  });

  test("one that goes on after each failure stops at the end of its time, and the next source has its own", async () => {
    const db = memoryDb();
    let asked = 0;
    const stubborn = async (fetchImpl: FetchLike) => {
      for (let page = 0; page < 200; page += 1) {
        asked += 1;
        await reads("silent")(fetchImpl).catch(() => {});
      }
    };
    const started = performance.now();
    const result = await runSync({ db, adapters: [source("stubborn", stubborn), source("after", reads("fine"))], limits: LIMITS });
    expect(performance.now() - started).toBeLessThan(2000);
    expect(asked).toBe(200);
    expect(result.sourceErrors).toEqual({});
  });

  test("an answer comes through whole: its status, its headers and its body", async () => {
    let seen: unknown;
    const ask = async (fetchImpl: FetchLike) => {
      const response = await fetchImpl(`${site.url}fine`, {});
      seen = [response.ok, response.status, response.headers.get("x-kind"), await response.text()];
    };
    await runSync({ db: memoryDb(), adapters: [source("one", ask)], limits: LIMITS });
    expect(seen).toEqual([true, 203, "test", "fine"]);
  });

  test("a source that bounds itself gets no fetch: BookMyShow takes that as 'use curl'", async () => {
    let given: unknown = "nothing";
    const own: SourceAdapter = {
      name: "own",
      ownLimits: true,
      fetch: async ({ fetchImpl }) => {
        given = fetchImpl;
        return [];
      },
    };
    await runSync({ db: memoryDb(), adapters: [own] });
    expect(given).toBeUndefined();
    const named = SOURCE_ADAPTERS.filter((adapter) => adapter.ownLimits).map((adapter) => adapter.name);
    expect(named).toEqual(["bookmyshow", ...SOURCE_ADAPTERS.filter((adapter) => adapter.optIn).map((adapter) => adapter.name)]);
  });

  test("a run in which every source failed is a failed run", async () => {
    const db = memoryDb();
    const result = await runSync({ db, adapters: [source("silent", reads("silent"))], limits: LIMITS });
    expect(result.state).toBe("failed");
    expect(db.query("SELECT state, finished_at IS NOT NULL AS finished FROM sync_run").all()).toEqual([{ state: "failed", finished: 1 }]);
  });
});

describe("the real commands", () => {
  const dir = mkdtempSync(join(tmpdir(), "turnout-cli-"));
  afterAll(() => rmSync(dir, { recursive: true }));
  const cli = (args: string[], env: Record<string, string>) =>
    Bun.spawn([process.execPath, join(import.meta.dir, "../src/cli.ts"), ...args], {
      cwd: dir,
      env: { ...process.env, ...env },
      stdout: "pipe",
      stderr: "pipe",
    });
  const file = (name: string) => {
    const path = join(dir, name);
    const db = openDb(path);
    migrate(db);
    return { path, db };
  };
  const until = async (holds: () => unknown) => {
    for (let tries = 0; tries < 200 && !(await holds()); tries += 1) await Bun.sleep(50);
  };

  test("sync exits 1 when every source it asked failed", async () => {
    const { path, db } = file("failed.db");
    const sync = cli(["sync", "--db", path, "--sources", "communitie"], { COMMUNITIE_BASE_URL: `${site.url}down` });
    expect(await sync.exited).toBe(1);
    expect(db.query("SELECT state FROM sync_run").all()).toEqual([{ state: "failed" }]);
    db.close();
  });

  test("a sync that is stopped closes its run as failed, so it blocks nothing", async () => {
    const { path, db } = file("stopped.db");
    const sync = cli(["sync", "--db", path, "--sources", "communitie"], { COMMUNITIE_BASE_URL: `${site.url}silent` });
    await until(() => db.query("SELECT 1 FROM sync_run WHERE state = 'running'").get());
    sync.kill("SIGTERM");
    expect(await sync.exited).toBe(143);
    expect(db.query("SELECT state, error FROM sync_run").all()).toEqual([{ state: "failed", error: "stopped by SIGTERM" }]);
    db.close();
  });

  test("a page that throws is a 500 that no cache keeps, told once, with nothing of the message, while the health check is fine", async () => {
    const { path, db } = file("serve.db");
    const port = String(20_000 + Math.floor(Math.random() * 20_000));
    const server = cli(["serve", "--db", path, "--port", port, "--no-ticker"], {
      TURNOUT_ENV: "development",
      FILES_DIR: join(dir, "files"),
    });
    try {
      const get = (at: string) => fetch(`http://127.0.0.1:${port}${at}`).catch(() => null);
      await until(async () => (await get("/api/app/v1/health"))?.ok);
      expect((await get("/"))?.status).toBe(200);
      // A stranger's malformed address is their mistake: an alert for it would also hold back the real one below for an hour.
      for (const head of ["HTTP/1.1\r\nHost: x:99999", "HTTP/1.1\r\nHost: ", "HTTP/1.0"]) {
        expect(await firstLine(Number(port), `GET / ${head}\r\nConnection: close\r\n\r\n`)).toContain(" 400 ");
      }
      db.exec("ALTER TABLE city_place RENAME TO gone");
      for (const at of ["/", "/e/none"]) {
        const response = await get(at);
        expect([response?.status, response?.headers.get("cache-control"), await response?.text()]).toEqual([
          500,
          "no-store",
          "Something went wrong!",
        ]);
      }
      expect((await get("/api/app/v1/health"))?.status).toBe(200);
    } finally {
      server.kill("SIGTERM");
    }
    const [out, errors] = await Promise.all([new Response(server.stdout).text(), new Response(server.stderr).text()]);
    expect(errors.match(/\[turnout alert\].*/g)).toEqual([
      "[turnout alert] server_error site: a page failed with SQLiteError (SQLITE_ERROR)",
    ]);
    const lines = out.split("\n").filter((line) => line.includes('"method":"SITE"'));
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0] as string).where[0]).toMatch(/ src\/.+:\d+:\d+$/);
    expect(out + errors).not.toContain("no such table");
    db.close();
  });
});
