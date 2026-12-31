import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Runs deploy/release.sh against a host made of a temp folder: its absolute paths are moved there, and systemctl, sudo, curl and the
 * rest are stubs. The databases are real files, and "starting" a release migrates one as src/migrate.ts would.
 */
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const STUBS: Record<string, string> = {
  // `sudo -u <user> [NAME=value...] command`
  sudo: 'shift 2; exec env "$@"',
  bun: `[ "$1" = install ] && exit 0; exec "${process.execPath}" "$@"`,
  install: "",
  journalctl: "",
  curl: 'case "$*" in *:3002/*) env=staging ;; *) env=production ;; esac; case "$*" in *:300?/) ! grep -qx "$env" "$ROOT/pages-broken" || exit 1 ;; esac; [ -e "$ROOT/up-$env" ]',
  timeout: 'shift; exec /usr/bin/timeout 0.3 "$@"',
  systemctl: `
    echo "$*" >> "$ROOT/log"
    [ "$1" = is-enabled ] && { grep -qx production "$ROOT/timers"; exit; }
    [ "$*" = "stop turnout@staging" ] && rm -f "$ROOT/up-staging"
    [ "$1" = restart ] || exit 0
    for unit in "$@"; do
      case "$unit" in turnout@*) "$ROOT/bin/start" "\${unit#turnout@}" ;; esac
    done`,
  // The app: refuses a newer database, migrates an older one, and is then up unless this release is broken there.
  start: `
    rm -f "$ROOT/up-$1"
    release="$(readlink -f "$ROOT/srv/turnout/current")"
    DB="$ROOT/data/$1/$1.db" KNOWS="$(cat "$release/knows")" "${process.execPath}" -e '
      const { Database } = require("bun:sqlite");
      const db = new Database(process.env.DB);
      const { user_version } = db.query("PRAGMA user_version").get();
      if (user_version > Number(process.env.KNOWS)) process.exit(1);
      db.exec("PRAGMA user_version = " + process.env.KNOWS);' || exit 0
    grep -qx "$1" "$release/broken" || touch "$ROOT/up-$1"`,
};

interface Host {
  knows: number;
  broken?: string[];
  /** Where its pages fail though its health check is fine. */
  pagesBroken?: string[];
  litestream?: string;
  production?: boolean;
  /** An earlier release migrated staging to this version and failed, so staging is stopped. */
  stoppedAt?: number;
}

function host({ knows, broken = [], pagesBroken = [], production = true, stoppedAt, litestream }: Host) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "release-")));
  roots.push(root);
  for (const dir of ["bin", "etc/turnout", "data/staging", "data/production"]) mkdirSync(join(root, dir), { recursive: true });
  for (const [name, body] of Object.entries(STUBS)) {
    writeFileSync(join(root, "bin", name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(root, "bin", name), 0o755);
  }
  const release = (sha: string, steps: number, bad: string[]) => {
    const dir = join(root, "srv/turnout/releases", sha);
    mkdirSync(join(dir, "deploy"), { recursive: true });
    writeFileSync(join(dir, "knows"), String(steps));
    writeFileSync(join(dir, "broken"), bad.join("\n"));
    writeFileSync(join(dir, "deploy/none.sh"), "");
    return dir;
  };
  const old = release("old", 5, []);
  const next = release("new", knows, broken);
  symlinkSync(old, join(root, "srv/turnout/current"));
  writeFileSync(join(root, "etc/turnout/production.env"), production ? "GRIEVANCE_NAME=Someone\n" : "GRIEVANCE_NAME=\n");
  writeFileSync(join(root, "pages-broken"), pagesBroken.join("\n"));
  writeFileSync(join(root, "timers"), production ? "production\n" : "");
  if (litestream !== undefined) writeFileSync(join(root, "etc/turnout/litestream.env"), litestream);
  for (const env of production ? ["staging", "production"] : ["staging"]) {
    const db = new Database(join(root, `data/${env}/${env}.db`));
    db.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (x); PRAGMA user_version = 5");
    const stopped = env === "staging" && stoppedAt !== undefined;
    if (stopped) db.exec(`PRAGMA user_version = ${stoppedAt}`);
    db.close();
    if (!stopped) writeFileSync(join(root, `up-${env}`), "");
  }
  const script = readFileSync(new URL("../deploy/release.sh", import.meta.url), "utf8")
    .replaceAll("/usr/local/bin/bun", "bun")
    .replaceAll(/(^|[\s"=])\/(srv|etc|data)\//gm, `$1${root}/$2/`);
  writeFileSync(join(root, "release.sh"), script);
  const run = Bun.spawnSync(["bash", join(root, "release.sh"), "new"], {
    env: { ...process.env, PATH: `${join(root, "bin")}:${process.env.PATH}`, ROOT: root },
  });
  const log = readFileSync(join(root, "log"), "utf8");
  return {
    code: run.exitCode,
    said: run.stderr.toString(),
    live: realpathSync(join(root, "srv/turnout/current")) === next ? "new" : "old",
    up: ["staging", "production"].filter((env) => existsSync(join(root, `up-${env}`))),
    restarts: log.split("\n").filter((line) => /^(restart|stop) turnout@/.test(line)),
    timers: log.split("\n").filter((line) => /^(stop|start|enable) .*turnout-sync\.timer/.test(line) || line === "restart turnout@staging"),
  };
}

// `mv -T` and `readlink -f` as the host has them.
describe.skipIf(process.platform !== "linux")("release.sh", () => {
  test("restarts production only once staging answers", () => {
    expect(host({ knows: 6 })).toMatchObject({
      code: 0,
      live: "new",
      up: ["staging", "production"],
      restarts: ["restart turnout@staging", "restart turnout@production turnout-admin"],
    });
  });

  test("a release that fails on staging never reaches production", () => {
    expect(host({ knows: 5, broken: ["staging"] })).toMatchObject({
      code: 1,
      live: "old",
      up: ["staging", "production"],
      restarts: ["restart turnout@staging", "restart turnout@staging"],
    });
    // It had migrated staging, which the old release cannot open.
    const moved = host({ knows: 6, broken: ["staging"] });
    expect(moved).toMatchObject({
      code: 1,
      live: "old",
      up: ["production"],
      restarts: ["restart turnout@staging", "stop turnout@staging"],
    });
    expect(moved.said).toContain("Roll forward");
  });

  test("the timers wait from before the switch until the release is through, whatever becomes of it, and are not started where they never ran", () => {
    const names = "turnout-sync.timer turnout-posts.timer";
    const waited = [`stop ${names}`, "restart turnout@staging"];
    expect(host({ knows: 6 }).timers).toEqual([...waited, `enable --now ${names}`, `start ${names}`]);
    expect(host({ knows: 6, broken: ["staging"] }).timers).toEqual([...waited, `start ${names}`]);
    expect(host({ knows: 6, broken: ["production"] }).timers).toEqual([...waited, `start ${names}`]);
    expect(host({ knows: 6, production: false }).timers).toEqual(["restart turnout@staging"]);
  });

  test("a release whose pages fail does not pass, though its health check does", () => {
    expect(host({ knows: 5, pagesBroken: ["staging"] })).toMatchObject({ code: 1, live: "old", up: ["staging", "production"] });
    expect(host({ knows: 5, pagesBroken: ["production"] })).toMatchObject({ code: 1, live: "old" });
  });

  test("says so when production starts with no backup, or with one nobody watches", () => {
    expect(host({ knows: 6 }).said).toContain("production is NOT backed up");
    expect(host({ knows: 6, litestream: "LITESTREAM_HEARTBEAT_URL=\n" }).said).toContain("nobody is told when the backups stop");
    expect(host({ knows: 6, litestream: "LITESTREAM_HEARTBEAT_URL=https://hc.example/x\n" }).said).not.toContain("WARNING");
  });

  test("a second one that fails leaves staging stopped, where the first had migrated it", () => {
    const failed = host({ knows: 6, broken: ["staging"], stoppedAt: 6 });
    expect(failed).toMatchObject({
      code: 1,
      live: "old",
      up: ["production"],
      restarts: ["restart turnout@staging", "stop turnout@staging"],
    });
    expect(failed.said).toContain("Roll forward");
    expect(host({ knows: 6, stoppedAt: 6 })).toMatchObject({ code: 0, live: "new", up: ["staging", "production"] });
  });

  test("one that fails on production goes back when no database moved", () => {
    expect(host({ knows: 5, broken: ["production"] })).toMatchObject({ code: 1, live: "old", up: ["staging", "production"] });
  });

  test("one that fails on production after migrating it stays, and says to roll forward", () => {
    const failed = host({ knows: 6, broken: ["production"] });
    expect(failed).toMatchObject({
      code: 1,
      live: "new",
      restarts: ["restart turnout@staging", "restart turnout@production turnout-admin"],
    });
    expect(failed.said).toContain("NOT switching back");
    expect(failed.said).toContain("Roll forward");
  });

  test("before production is set up, a migrated staging is not switched back either", () => {
    expect(host({ knows: 6, broken: ["staging"], production: false })).toMatchObject({
      code: 1,
      live: "new",
      restarts: ["restart turnout@staging"],
    });
    expect(host({ knows: 5, broken: ["staging"], production: false })).toMatchObject({ code: 1, live: "old", up: ["staging"] });
  });
});
