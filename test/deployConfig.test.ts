import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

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

  test("the app is behind the proxy: the server env files name the header the proxy writes", () => {
    expect(read("deploy/setup.sh")).toContain("TRUST_PROXY_HEADER=x-forwarded-for");
  });

  test("the firewall opens SSH, 80 and 443 and nothing else", () => {
    const rules = read("deploy/setup.sh").match(/^ufw allow .*$/gm) ?? [];
    expect(rules.map((rule) => rule.replace(/\s*>.*$/, ""))).toEqual(["ufw allow OpenSSH", "ufw allow 80/tcp", "ufw allow 443/tcp"]);
  });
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

  test("the env template and the deploy steps name all three reviewer values: the server refuses to start on two", () => {
    const step = /^4\. Add the production values[\s\S]*?^5\./m.exec(read("docs/technical/deploy.md"))?.[0];
    const template = /# Add: .*/.exec(read("deploy/setup.sh"))?.[0];
    for (const text of [step, template])
      for (const name of ["REVIEWER_PHONE", "REVIEWER_OTP", "REVIEWER_UNTIL"]) expect(text).toContain(name);
  });

  test("the restore runs as root before the app and leaves the marker the app acts on", () => {
    expect(directive(unit("turnout@.service"), "ExecStartPre")).toEqual(["+/srv/turnout/current/deploy/prestart.sh %i"]);
    const prestart = read("deploy/prestart.sh");
    expect(prestart).toContain('touch "$DB_PATH.restored"');
    expect(read("src/app-api/restore.ts")).toContain('RESTORE_MARKER_SUFFIX = ".restored"');
  });
});
