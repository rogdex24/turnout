import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "..");

/**
 * One bad example per Biome grit plugin in lint/, plus one file outside every plugin's includes. Biome's stdin mode prints no
 * plugin diagnostics, so the files go in a temp tree with a copy of biome.json (without vcs, which needs a git checkout).
 */
const CASES = [
  { file: "apps/mobile/src/ui/sample.ts", source: 'export const tint = "#ff0000";\n', message: "No color literals in the app" },
  { file: "src/web/map/sample.ts", source: 'history.pushState({}, "", "/map");\n', message: "nuqs owns the URL on /map" },
  { file: "src/web/sample.ts", source: 'document.body.innerHTML = "<p>hi</p>";\n', message: "Do not build DOM from strings" },
];
const OUTSIDE = { file: "src/catalog/sample.ts", source: 'export const tint = "#ff0000";\n' };

/** Each plugin diagnostic as `file: message`, read from Biome's github reporter (one line per diagnostic). */
function pluginDiagnostics(): string[] {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "biome-plugins-"));
  try {
    const config = JSON.parse(fs.readFileSync(path.join(ROOT, "biome.json"), "utf8"));
    delete config.$schema;
    delete config.vcs;
    fs.writeFileSync(path.join(dir, "biome.json"), JSON.stringify(config));
    fs.cpSync(path.join(ROOT, "lint"), path.join(dir, "lint"), { recursive: true });
    for (const { file, source } of [...CASES, OUTSIDE]) {
      fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), source);
    }
    const result = Bun.spawnSync([path.join(ROOT, "node_modules/.bin/biome"), "lint", "--reporter=github", "."], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    return [...`${result.stdout}`.matchAll(/^::error title=plugin,file=([^,]+),[^:]*::(.*)$/gm)].map(
      (m) => `${path.relative(dir, m[1] as string)}: ${m[2]}`,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("each Biome grit plugin catches its bad example, and only inside its includes", () => {
  const found = pluginDiagnostics();
  for (const { file, message } of CASES) expect(found.some((line) => line.startsWith(`${file}: ${message}`))).toBe(true);
  expect(found.filter((line) => line.startsWith(`${OUTSIDE.file}:`))).toEqual([]);
  expect(found).toHaveLength(CASES.length);
}, 60_000);
