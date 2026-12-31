import { expect, test } from "bun:test";
import { siteResponse } from "../src/web/index.js";
import { puzzle, type Round } from "../src/web/table/puzzle.js";
import { memoryDb } from "./helpers.js";

const db = memoryDb();
const get = (path: string, headers?: HeadersInit) =>
  siteResponse(db, new Request(`http://localhost${path}`, { headers }), () => new Date("2026-10-10T06:00:00Z"), {
    analytics: { key: "phc_test", host: "https://us.i.posthog.com" },
  });
const read = async (path: string, headers?: HeadersInit) =>
  (await get(path, headers).text()).replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const right = (table: number, round: Round) => puzzle(table, round).answer + 1;

test("Start leads to a table nobody chose, and nothing keeps the answer", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) {
    const response = get("/table/new");
    expect(response.status).toBe(303);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("location")).toMatch(/^\/table\/[1-9]\d{3}$/);
    seen.add(response.headers.get("location")!);
  }
  expect(seen.size).toBeGreaterThan(10);
});

test("a typed number leads to its table, and one that is none says so without printing it", async () => {
  expect(get("/table?number=+4827+").headers.get("location")).toBe("/table/4827");
  for (const typed of ["", "12", "99999", "0999", "48.7", "-482", "1e3", "%3Cb%3Ezzz", "%D9%A4%D9%A8%D9%A2%D9%A7"]) {
    const response = get(`/table?number=${typed}`);
    expect([typed, response.status]).toEqual([typed, 200]);
    const html = await response.text();
    expect(html).toContain("from 1000 to 9999.");
    expect(html).not.toContain("zzz");
  }
  expect(await read("/table")).not.toContain('role="alert"');
});

test("an address with no table or no card behind it is a 404 with a way to the game", async () => {
  for (const path of ["12", "99999", "0999", "abc", "4827/7", "4827/0", "4827/1+3", "4827/4+3", "4827/constructor", "12/1", "4827.0"]) {
    const response = get(`/table/${path}`);
    expect([path, response.status]).toEqual([path, 404]);
    expect(await response.text()).toContain('href="/table"');
  }
  expect(get("/table/4827/1/2").status).toBe(404);
  expect(get("/table/4827/1/2").headers.get("referrer-policy")).toBe("no-referrer");
});

test("an odd round or answer gets the card, never a 500, and is not printed back", async () => {
  const plain = await read("/table/4827/2");
  for (const query of ["round=9", "round=zzz", "answer=zzz", "answer=0", "answer=5", "round=1&answer=%3Cscript%3Ezzz", "round=", "x=zzz"]) {
    const response = get(`/table/4827/2?${query}`);
    expect([query, response.status]).toEqual([query, 200]);
    expect([query, await read(`/table/4827/2?${query}`)]).toEqual([query, plain]);
  }
});

test("a wrong answer is the same card with one line on top, a right one is the word and the way on", async () => {
  for (const round of [1, 2, 3] as const) {
    const answer = right(4827, round);
    const word = `>${puzzle(4827, round).word}</p>`;
    for (const tapped of [1, 2, 3, 4]) {
      const html = await read(`/table/4827/3+4?round=${round}&answer=${tapped}`);
      expect(html.includes(word)).toBe(tapped === answer);
      expect(/<title>[^<]*, solved · Table 4827/.test(html)).toBe(tapped === answer);
      expect(html.includes("Not that one. Read the cards out again.")).toBe(tapped !== answer);
      expect(html.includes(`/table/4827/3+4?round=${round === 3 ? "end" : round + 1}"`)).toBe(tapped === answer);
    }
  }
});

test("only /table is for search and for PostHog, and no page sets a cookie", async () => {
  const pages = ["/table", "/table/4827", "/table/4827/2", "/table/4827/2?round=1&answer=1", "/table/4827/3+4?round=end", "/table/12"];
  for (const path of pages) {
    const html = await read(path);
    expect([path, html.includes('content="noindex"'), html.includes("posthog")]).toEqual([path, path !== "/table", path === "/table"]);
    expect(get(path).headers.get("set-cookie")).toBeNull();
    // The next page has PostHog, which sends the address a person came from.
    expect([path, get(path).headers.get("referrer-policy")]).toEqual([path, path === "/table" ? null : "no-referrer"]);
  }
  expect(await read("/sitemap.xml")).toContain("<loc>http://localhost/table</loc>");
  expect(await read("/privacy")).toContain('<a href="/table">A game for your table</a>');
});

test("no page speaks of winning, of a count, or of being alone", async () => {
  for (let table = 1000; table < 1040; table++)
    for (const path of ["", "/1", "/2?round=2", "/3?round=3", "/4?round=end", "/1+2?round=end"]) {
      const words = (await read(`/table/${table}${path}`)).replace(/<(script|style)[\s\S]*?<\/\1>|<footer[\s\S]*|<[^>]+>/g, " ");
      expect(words).not.toMatch(/\b(win|winner|won|score|points|strangers?|lonely|alone|verified|he|she|his|her|him)\b|\u2014/i);
    }
});

/** Reads a version 3-M code (29 modules, 42 bytes) as ISO/IEC 18004 lays it out. No repair, so one wrong module fails. */
function decode(dark: (x: number, y: number) => boolean): string {
  const size = 29;
  // The format bits along the top left: two for the level, three for the mask, under their own fixed mask.
  const format = [0, 1, 2, 3, 4].reduce((bits, x) => bits * 2 + Number(dark(x, 8)), 0) ^ 0b10101;
  expect(format >> 3).toBe(0); // level M
  const mask = [
    (x: number, y: number) => (x + y) % 2,
    (_: number, y: number) => y % 2,
    (x: number) => x % 3,
    (x: number, y: number) => (x + y) % 3,
    (x: number, y: number) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2,
    (x: number, y: number) => ((x * y) % 2) + ((x * y) % 3),
    (x: number, y: number) => (((x * y) % 2) + ((x * y) % 3)) % 2,
    (x: number, y: number) => (((x + y) % 2) + ((x * y) % 3)) % 2,
  ][format & 7]!;
  const isFixed = (x: number, y: number) =>
    (x < 9 && y < 9) ||
    (x > size - 9 && y < 9) ||
    (x < 9 && y > size - 9) ||
    x === 6 ||
    y === 6 ||
    (Math.abs(x - 22) < 3 && Math.abs(y - 22) < 3);
  const bits: number[] = [];
  for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < size; i++) {
      const y = up ? size - 1 - i : i;
      for (const x of [right, right - 1]) if (!isFixed(x, y)) bits.push(Number(dark(x, y) !== (mask(x, y) === 0)));
    }
  }
  const number = (from: number, length: number) => bits.slice(from, from + length).reduce((value, bit) => value * 2 + bit, 0);
  expect(number(0, 4)).toBe(4); // bytes
  return String.fromCharCode(...Array.from({ length: number(4, 8) }, (_, i) => number(12 + i * 8, 8)));
}

test("the code is the page's own full address, dark on white with four modules of quiet", async () => {
  for (const [headers, address] of [
    [{}, "http://localhost/table/4827"],
    [{ "x-forwarded-proto": "https" }, "https://localhost/table/4827"],
  ] as const) {
    const svg = /<svg class="qr"[\s\S]*?<\/svg>/.exec(await read("/table/4827", headers))![0];
    expect(svg).toContain('viewBox="0 0 37 37"');
    expect(svg).toContain('d="M0 0h37v37H0z" fill="white"');
    const dots = new Set(Array.from(svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g), ([, x, y]) => `${Number(x) - 4},${Number(y) - 4}`));
    expect(decode((x, y) => dots.has(`${x},${y}`))).toBe(address);
  }
});
