import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");
const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, ".dependency-cruiser.json"), "utf8"));
const RULE_NAMES: string[] = CONFIG.forbidden.map((rule: { name: string }) => rule.name);

interface Violation {
  from: string;
  to: string;
  rule: { name: string };
}

/** Run depcruise on a throwaway tree that holds the repo's rules and the given files, and return its JSON result. */
function cruise(files: Record<string, string>): Violation[] {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "depcruise-"));
  try {
    const config = structuredClone(CONFIG);
    delete config.options.tsConfig;
    fs.writeFileSync(path.join(dir, ".dependency-cruiser.json"), JSON.stringify(config));
    for (const [name, source] of Object.entries(files)) {
      const file = path.join(dir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, source);
    }
    const roots = ["src", "packages", "apps"].filter((root) => fs.existsSync(path.join(dir, root)));
    const result = Bun.spawnSync(
      [path.join(ROOT, "node_modules/.bin/depcruise"), "--config", ".dependency-cruiser.json", "--output-type", "json", ...roots],
      { cwd: dir, stdout: "pipe", stderr: "pipe", env: { ...process.env, PATH: process.env.PATH ?? "" } },
    );
    if (result.stdout.length === 0) throw new Error(`depcruise printed nothing: ${result.stderr}`);
    const json = JSON.parse(result.stdout.toString()) as { summary: { violations: Violation[] } };
    return json.summary.violations;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * One bad import per rule: `from` imports `to` (a path or a package). A relative `to` is created as an empty module unless another
 * fixture already writes it. Each fixture uses its own files, so all of them go in one tree and one depcruise run.
 */
/** depcruise starts Node and resolves the whole tree; a loaded CI runner can take more than bun's 5 s default. */
const CRUISE_TIMEOUT_MS = 60_000;

const BAD: { rule: string; from: string; to: string; extra?: Record<string, string> }[] = [
  { rule: "utils-imports-nothing", from: "src/utils/u1.ts", to: "../catalog/c0.ts" },
  { rule: "catalog-imports-utils-only", from: "src/catalog/c1.ts", to: "../curation/m0.ts" },
  { rule: "curation-imports-catalog-and-utils-only", from: "src/curation/m1.ts", to: "../web/w0.ts" },
  { rule: "ingestion-never-imports-web-or-curation", from: "src/ingestion/i1.ts", to: "../web/w0.ts" },
  { rule: "web-never-imports-ingestion", from: "src/web/w1.ts", to: "../ingestion/i0.ts" },
  { rule: "sources-do-not-import-each-other", from: "src/ingestion/sources/one.ts", to: "./two.ts" },
  { rule: "only-cli-imports-the-composition-root", from: "src/other1.ts", to: "./migrate.ts" },
  { rule: "only-cli-imports-admin", from: "src/other2.ts", to: "./admin/a0.ts" },
  { rule: "admin-never-imports-web", from: "src/admin/a1.ts", to: "../web/w0.ts" },
  { rule: "admin-takes-little-from-ingestion", from: "src/admin/a2.ts", to: "../ingestion/i0.ts" },
  { rule: "admin-ui-is-browser-only", from: "src/admin/ui/x.ts", to: "../../catalog/c0.ts" },
  { rule: "web-ui-is-a-leaf", from: "src/web/ui/x.ts", to: "../w0.ts" },
  { rule: "contract-is-pure", from: "packages/contract/x.ts", to: "../../src/utils/u0.ts" },
  { rule: "src-not-to-apps", from: "src/utils/u2.ts", to: "../../apps/mobile/src/model/m0.ts" },
  { rule: "design-tokens-is-data", from: "packages/design-tokens/x.ts", to: "../contract/c0.ts" },
  { rule: "social-model-pure", from: "src/social/model/a.ts", to: "../members.ts" },
  { rule: "social-model-no-io", from: "src/social/model/b.ts", to: "node:fs" },
  { rule: "social-model-no-bun", from: "src/social/model/c.ts", to: "bun:sqlite" },
  { rule: "web-never-imports-social", from: "src/web/w2.ts", to: "../social/model/tunables.ts" },
  { rule: "parked-go-together-is-not-wired", from: "src/app-api/z.ts", to: "../social/model/grouping.ts" },
  { rule: "social-layer", from: "src/social/s1.ts", to: "../curation/m0.ts" },
  { rule: "app-api-layer", from: "src/app-api/x.ts", to: "../web/w0.ts" },
  { rule: "only-cli-imports-app-api", from: "src/other3.ts", to: "./app-api/y.ts" },
  { rule: "app-not-to-server", from: "apps/mobile/src/x.ts", to: "../../../src/utils/u0.ts" },
  { rule: "ui-is-a-leaf", from: "apps/mobile/src/ui/a.ts", to: "../screens/s0.ts" },
  { rule: "model-is-pure", from: "apps/mobile/src/model/a.ts", to: "../ui/b0.ts" },
  { rule: "routes-are-entry", from: "apps/mobile/src/screens/s1.ts", to: "../app/index.ts" },
  {
    rule: "haptics-only-in-moments",
    from: "apps/mobile/src/ui/c.ts",
    to: "expo-haptics",
    extra: {
      "node_modules/expo-haptics/package.json": '{ "name": "expo-haptics", "main": "index.js" }\n',
      "node_modules/expo-haptics/index.js": "module.exports = {};\n",
    },
  },
  { rule: "no-circular", from: "src/web/cycle1.ts", to: "./cycle2.ts", extra: { "src/web/cycle2.ts": 'import "./cycle1.ts";\n' } },
];

function badTree(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const fixture of BAD) Object.assign(files, fixture.extra);
  for (const fixture of BAD) {
    files[fixture.from] = `import "${fixture.to}";\n`;
    if (fixture.to.startsWith(".")) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(fixture.from), fixture.to));
      files[target] ??= "export {};\n";
    }
  }
  return files;
}

describe("dependency rules", () => {
  test("every rule in .dependency-cruiser.json has a bad fixture", () => {
    expect(BAD.map((fixture) => fixture.rule).sort()).toEqual([...RULE_NAMES].sort());
  });

  test(
    "each bad fixture fails with its rule's name",
    () => {
      // The json reporter exits 0 whatever it finds, so the violations list is the evidence.
      const violations = cruise(badTree());
      const missing = BAD.filter(
        (fixture) => !violations.some((violation) => violation.rule.name === fixture.rule && violation.from === fixture.from),
      ).map((fixture) => fixture.rule);
      expect(missing).toEqual([]);
    },
    CRUISE_TIMEOUT_MS,
  );

  test(
    "a clean tree passes",
    () => {
      const violations = cruise({
        "src/utils/u.ts": "export const u = 1;\n",
        "src/catalog/c.ts": 'import { u } from "../utils/u.ts";\nexport const c = u;\n',
        "src/social/model/tunables.ts": "export const x = 1;\n",
        "src/web/page.ts": 'import { c } from "../catalog/c.ts";\nexport const z = c;\n',
        "src/app-api/x.ts": 'import { x } from "../social/model/tunables.ts";\nexport const a = x;\n',
        // What the review queue takes from ingestion: the post store, the caption reader, the reader of Instagram and the search of ads.
        "src/ingestion/caption.ts": "export const read = 1;\n",
        "src/ingestion/posts.ts": "export const add = 1;\n",
        "src/ingestion/instagram.ts": "export const fetched = 1;\n",
        "src/ingestion/ads.ts": "export const searched = 1;\n",
        "src/admin/posts.ts":
          'import { read } from "../ingestion/caption.ts";\nimport { add } from "../ingestion/posts.ts";\nimport { fetched } from "../ingestion/instagram.ts";\nimport { searched } from "../ingestion/ads.ts";\nexport const p = read + add + fetched + searched;\n',
        "src/admin/ui/types.ts": 'import type { p } from "../posts.ts";\nexport type P = typeof p;\n',
        "src/cli.ts": 'import { a } from "./app-api/x.ts";\nimport { z } from "./web/page.ts";\nexport const run = a + z;\n',
        "apps/mobile/src/ui/moments.ts": 'import "expo-haptics";\n',
        "node_modules/expo-haptics/package.json": '{ "name": "expo-haptics", "main": "index.js" }\n',
        "node_modules/expo-haptics/index.js": "module.exports = {};\n",
      });
      expect(violations).toEqual([]);
    },
    CRUISE_TIMEOUT_MS,
  );
});
