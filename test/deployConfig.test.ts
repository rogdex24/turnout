import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SEEDED_SOURCES } from "../src/ingestion/schema.js";
import { SOURCE_ADAPTERS } from "../src/ingestion/sources/registry.js";
import { SOURCE_LIMITS, selectAdapters } from "../src/ingestion/sync.js";

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the sync's unit leaves every source its whole time, one after another", () => {
  const minutes = Number(/^TimeoutStartSec=(\d+)min$/m.exec(read("deploy/turnout-sync.service"))?.[1]);
  const enabled = selectAdapters(SOURCE_ADAPTERS).filter(({ name }) =>
    SEEDED_SOURCES.some((s) => s.key === name && s.terms !== "restricted"),
  );
  expect(enabled).toHaveLength(7);
  expect(minutes).toBeGreaterThan((enabled.length * SOURCE_LIMITS.totalMs) / 60_000);
});

test("a stop of the backups is told: the heartbeat's address goes from the operator's machine to Litestream", () => {
  expect(read("deploy/litestream.yml")).toMatch(/^heartbeat-url: \$\{LITESTREAM_HEARTBEAT_URL\}$/m);
  expect(read("deploy/deploy.sh")).toContain("LITESTREAM_HEARTBEAT_URL=%s");
});

test("a request waits for an app that restarts, at every site", () => {
  const caddy = read("deploy/Caddyfile");
  expect(caddy.match(/reverse_proxy [^\n]*\{\n\t\tlb_try_duration 10s\n\t\}/g)).toHaveLength(
    caddy.match(/^\treverse_proxy/gm)?.length ?? 0,
  );
});

describe("deploy files hold the server's transport settings", () => {
  test("every Caddy site sends HSTS for a year, so the app is reached over TLS only", () => {
    const caddy = read("deploy/Caddyfile");
    expect(caddy).toContain('header Strict-Transport-Security "max-age=31536000; includeSubDomains"');
    expect(caddy.indexOf("Strict-Transport-Security")).toBeGreaterThan(caddy.indexOf("(common)"));
    expect(caddy.indexOf("Strict-Transport-Security")).toBeLessThan(caddy.indexOf("{$TURNOUT_DOMAIN}"));
    const sites = caddy.match(/^\S.*\{$/gm)?.filter((line) => line.includes("TURNOUT_DOMAIN")) ?? [];
    expect(sites).toHaveLength(2);
    expect(caddy.match(/import common/g)).toHaveLength(sites.length);
  });

  test("every Caddy site says its types are what they say, and lets no other site frame it", () => {
    const common = read("deploy/Caddyfile").split("{$TURNOUT_DOMAIN}")[0] ?? "";
    expect(common).toContain("header X-Content-Type-Options nosniff");
    expect(common).toContain(`header Content-Security-Policy "frame-ancestors 'none'"`);
  });

  test("the app is behind the proxy: the server env files name the header the proxy writes", () => {
    expect(read("deploy/setup.sh")).toContain("TRUST_PROXY_HEADER=x-forwarded-for");
  });

  test("the firewall opens SSH, 80 and 443 and nothing else", () => {
    const rules = read("deploy/setup.sh").match(/^ufw allow .*$/gm) ?? [];
    expect(rules.map((rule) => rule.replace(/\s*>.*$/, ""))).toEqual(["ufw allow OpenSSH", "ufw allow 80/tcp", "ufw allow 443/tcp"]);
  });
});

test("only the two EAS workflows hold the Expo token, behind an approval, and none of them runs a package it fetched beside it", () => {
  const dir = new URL("../.github/workflows/", import.meta.url);
  const holders = readdirSync(dir).filter((file) => readFileSync(new URL(file, dir), "utf8").includes("secrets.EXPO_TOKEN"));
  expect(holders.sort()).toEqual(["eas-build.yml", "eas-update.yml"]);
  for (const file of holders) {
    const text = readFileSync(new URL(file, dir), "utf8");
    expect(text).toContain("    environment: expo\n");
    expect(text).not.toMatch(/run: (?:bunx|npx)/);
    const install = text.split("      - ").find((step) => step.includes("npm install"));
    expect(install).toContain("--ignore-scripts --before=");
    expect(install).not.toContain("secrets.");
  }
});

test("a newer push takes the place of a preview update that waits for its approval", () => {
  expect(read(".github/workflows/eas-update.yml")).toContain("  group: eas-update\n  cancel-in-progress: true\n");
});

describe("each environment is its own user with its own data", () => {
  const unit = (name: string) => read(`deploy/${name}`);
  const directive = (text: string, key: string) =>
    (text.match(new RegExp(`^${key}=(.*)$`, "gm")) ?? []).map((l) => l.slice(key.length + 1));

  test("the app runs as turnout-<env> and can write /data/<env> only", () => {
    const app = unit("turnout@.service");
    expect(directive(app, "User")).toEqual(["turnout-%i"]);
    expect(directive(app, "Group")).toEqual(["turnout-%i"]);
    expect(directive(app, "ReadWritePaths")).toEqual(["/data/%i"]);
    expect(directive(app, "ProtectSystem")).toEqual(["strict"]);
  });

  test("the admin, the sync and the reader of posts run as the production user and can write /data/production only; only the admin sees the files", () => {
    for (const name of ["turnout-admin.service", "turnout-sync.service", "turnout-posts.service"]) {
      const text = unit(name);
      expect(directive(text, "User")).toEqual(["turnout-production"]);
      expect(directive(text, "ReadWritePaths")).toEqual(["/data/production"]);
      expect(directive(text, "EnvironmentFile")).toEqual(["/etc/turnout/production.env"]);
    }
    for (const name of ["turnout-sync.service", "turnout-posts.service"])
      expect(directive(unit(name), "InaccessiblePaths")).toEqual(["/data/production/files"]);
  });

  test("a release installs and starts both timers, and the posts are read once a day", () => {
    const release = read("deploy/release.sh");
    for (const name of ["turnout-sync", "turnout-posts"]) {
      expect(release).toContain(`deploy/${name}.service`);
      expect(release).toContain(`deploy/${name}.timer`);
    }
    expect(release).toContain("systemctl enable --now turnout-sync.timer turnout-posts.timer");
    expect(directive(unit("turnout-posts.timer"), "OnCalendar")).toEqual(["*-*-* 05:00:00 Asia/Kolkata"]);
    expect(unit("turnout-posts.service")).toContain("bun src/cli.ts read-posts --db");
  });

  test("no unit runs as the code owner or can write all of /data", () => {
    for (const name of ["turnout@.service", "turnout-admin.service", "turnout-sync.service", "turnout-posts.service"]) {
      const text = unit(name);
      expect(directive(text, "User")).not.toContain("turnout");
      expect(directive(text, "ReadWritePaths")).not.toContain("/data");
    }
  });

  test("staging's user cannot reach production's ports on loopback, in IPv4 and IPv6, and a second run adds no second rule", () => {
    const setup = read("deploy/setup.sh");
    const loop = /^for rules in before[\s\S]*?^done$/m.exec(setup)?.[0];
    if (loop === undefined) throw new Error("setup.sh has no loop over the firewall's rules");
    // The users exist before the rule names one.
    expect(setup.indexOf("useradd --system --no-create-home")).toBeLessThan(setup.indexOf(loop));
    const dir = mkdtempSync(join(tmpdir(), "ufw-"));
    try {
      const chains = [
        ["before.rules", "ufw-before-output"],
        ["before6.rules", "ufw6-before-output"],
      ] as const;
      for (const [file, chain] of chains) writeFileSync(join(dir, file), `*filter\n-A ${chain} -o lo -j ACCEPT\nCOMMIT\n`);
      const run = () => Bun.spawnSync(["bash", "-euo", "pipefail", "-c", loop.replaceAll("/etc/ufw", dir)]).exitCode;
      expect([run(), run()]).toEqual([0, 0]);
      for (const [file, chain] of chains)
        expect(readFileSync(join(dir, file), "utf8").split("\n")).toEqual([
          "*filter",
          `-A ${chain} -o lo -p tcp -m multiport --dports 3000,3001 -m owner --uid-owner turnout-staging -j REJECT`,
          `-A ${chain} -o lo -j ACCEPT`,
          "COMMIT",
          "",
        ]);
      writeFileSync(join(dir, "before.rules"), "*filter\nCOMMIT\n");
      expect(run()).toBe(1);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("env files are root's alone, and the database paths match the per-environment directories", () => {
    const setup = read("deploy/setup.sh");
    expect(setup).toContain('chown root:root "$file"');
    expect(setup).toContain('chmod 0600 "$file"');
    expect(setup).not.toMatch(/chown root:turnout/);
    expect(setup).toContain('echo "DB_PATH=/data/$name/$name.db"');
    expect(setup).toContain('echo "FILES_DIR=/data/$name/files"');
    expect(read("deploy/deploy.sh")).toContain("sudo install -o root -g root -m 0600 /dev/stdin /etc/turnout/litestream.env");
    expect(read("deploy/litestream.yml")).toContain("- path: /data/production/production.db");
  });

  test("the env template and the deploy steps name all three reviewer values and the alert address: the server refuses to start without them", () => {
    const step = /^4\. Add the production values[\s\S]*?^5\./m.exec(read("docs/technical/deploy.md"))?.[0];
    const template = /# Add: .*/.exec(read("deploy/setup.sh"))?.[0];
    for (const text of [step, template])
      for (const name of ["OPERATOR_ALERT_WEBHOOK_URL", "REVIEWER_PHONE", "REVIEWER_OTP", "REVIEWER_UNTIL"]) expect(text).toContain(name);
  });

  test("a lost production database is made again by the app alone: every other command refuses, and leaves no file", async () => {
    const dir = mkdtempSync(join(tmpdir(), "lost-"));
    try {
      for (const command of ["sync", "admin", "read-posts", "geocode", "mute", "places-import"]) {
        const child = Bun.spawn(["bun", "src/cli.ts", command, "--db", join(dir, "production.db")], {
          cwd: new URL("..", import.meta.url).pathname,
          env: { PATH: process.env.PATH, TURNOUT_ENV: "production" },
          stdout: "ignore",
          stderr: "pipe",
        });
        expect(await new Response(child.stderr).text()).toContain("Start turnout@production first");
        expect(await child.exited).toBe(1);
      }
      expect(readdirSync(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("a restore has longer than the 90 seconds systemd gives a start", () => {
    expect(directive(unit("turnout@.service"), "TimeoutStartSec")).toEqual(["15min"]);
  });

  test("no search engine lists staging, whose events are made up", () => {
    const [, staging = ""] = read("deploy/Caddyfile").split("staging.{$TURNOUT_DOMAIN}");
    expect(staging).toContain('header X-Robots-Tag "noindex, nofollow"');
    expect(read("deploy/Caddyfile").match(/X-Robots-Tag/g)).toHaveLength(1);
  });

  test("the restore runs as root before the app and leaves the marker the app acts on", () => {
    expect(directive(unit("turnout@.service"), "ExecStartPre")).toEqual(["+/srv/turnout/current/deploy/prestart.sh %i"]);
    const prestart = read("deploy/prestart.sh");
    expect(prestart).toContain('touch "$DB_PATH.restored"');
    expect(read("src/app-api/restore.ts")).toContain('RESTORE_MARKER_SUFFIX = ".restored"');
  });
});
