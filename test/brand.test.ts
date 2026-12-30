import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { MARK as APP_MARK } from "../apps/mobile/src/ui/markShape.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { MARK } from "../src/utils/markShape.js";
import { SITE_NAME } from "../src/web/config.js";
import { siteResponse } from "../src/web/index.js";
import { memoryDb } from "./helpers.js";

const db = memoryDb();
const get = (path: string) => siteResponse(db, new Request(`http://local${path}`)) as Response;

test("the favicon is served as SVG and /favicon.ico points at it", async () => {
  const svg = get("/favicon.svg");
  expect(svg.status).toBe(200);
  expect(svg.headers.get("content-type")).toContain("image/svg+xml");
  expect(await svg.text()).toContain("<svg");

  const ico = get("/favicon.ico");
  expect(ico.status).toBe(301);
  expect(ico.headers.get("location")).toBe("/favicon.svg");
});

test("the touch icon is a PNG", async () => {
  const icon = get("/apple-touch-icon.png");
  expect(icon.headers.get("content-type")).toBe("image/png");
  expect(new TextDecoder().decode((await icon.bytes()).slice(1, 4))).toBe("PNG");
});

test("the mark is the app's", () => {
  expect(JSON.stringify(MARK)).toBe(JSON.stringify(APP_MARK));
});

test("every page, tag, feed and calendar prints the one name", async () => {
  const site = memoryDb();
  const now = () => new Date("2026-10-10T06:00:00Z");
  putEvent(site, {
    id: "e1",
    title: "Jazz night",
    startsAt: "2026-10-11T12:00:00.000Z",
    venueId: resolveVenueId(site, { name: "Near Hall", area: "gachibowli" }),
    venueName: "Near Hall",
    category: "music",
    url: "https://example.com/e",
    at: now().toISOString(),
  });
  const read = async (route: string) =>
    (await (siteResponse(site, new Request(`http://local${route}`), now) as Response).text()).replaceAll("<!-- -->", "");
  for (const route of [
    "/",
    "/c/music",
    "/map",
    "/e/e1",
    "/i/e1",
    "/picks",
    "/places",
    "/privacy",
    "/terms",
    "/delete-account",
    "/e/none",
  ]) {
    const html = await read(route);
    expect([route, /<title>([^<]*)<\/title>/.exec(html)?.[1]?.endsWith(` · ${SITE_NAME}`)]).toEqual([route, true]);
    expect([route, html.includes(`role="img" aria-label="${SITE_NAME}"`)]).toEqual([route, true]);
    expect([route, html.includes('<link rel="icon" href="/favicon.svg"') && html.includes("/apple-touch-icon.png")]).toEqual([route, true]);
  }
  expect(await read("/delete-account")).toContain(`Delete your ${SITE_NAME} account`);
  expect(await read("/i/e1")).toContain(`property="og:site_name" content="${SITE_NAME}"`);
  expect(await read("/llms.txt")).toStartWith(`# ${SITE_NAME} `);
  expect(await read("/events.ics")).toContain(`X-WR-CALNAME:${SITE_NAME}: events`);
  expect(await read("/feeds/music.ics")).toContain(`X-WR-CALNAME:${SITE_NAME}: music`);
  expect(await read("/e/e1.ics")).toContain(`X-WR-CALNAME:${SITE_NAME}\r\n`);
  site.close();
});

test("the name is written once in the site's code, so one line renames it", () => {
  const files = fs.readdirSync("src/web", { recursive: true, encoding: "utf8" }).filter((file) => /\.(ts|tsx|css)$/.test(file));
  expect(files.filter((file) => fs.readFileSync(path.join("src/web", file), "utf8").includes(SITE_NAME))).toEqual(["config.ts"]);
});

test("the listing and the map apply a stored theme before paint and ship the toggle", async () => {
  for (const path of ["/", "/map"]) {
    const html = await get(path).text();
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toContain('localStorage.getItem("theme")');
    expect(html).toContain('id="theme-toggle"');
  }
  // The listing wires its toggle with an inline script; the map's is a React component in the bundle.
  expect(await get("/").text()).toContain('dispatchEvent(new Event("themechange"))');
});
