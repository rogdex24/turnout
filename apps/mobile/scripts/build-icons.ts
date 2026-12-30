/**
 * Draws the app icons and the splash mark into `assets/`, and the site's touch icon, from the mark's shape (`src/ui/markShape.ts`) and the colors in DESIGN.md.
 * Run `bun apps/mobile/scripts/build-icons.ts` after either changes, and commit the PNGs. It uses the Playwright browser the e2e tests
 * already need, so there is no image package.
 */
import path from "node:path";
import { colors } from "@turnout/design-tokens/tokens";
import { chromium } from "playwright";
import { MARK } from "../src/ui/markShape";

const c = colors.dark;
const { x, y, width, height, r } = MARK.body;
const mark = (fill: string, scale = 1, heads: readonly number[] = MARK.heads) =>
  `<g fill="${fill}" transform="translate(512 512) scale(${scale}) translate(-512 -520)">${heads
    .map((cx) => `<circle cx="${cx}" cy="${MARK.head.y}" r="${MARK.head.r}"/>`)
    .join("")}<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${r}"/></g>`;

const light = `<radialGradient id="light" cx=".5" cy="1.04" r="1.08">
  <stop offset="0" stop-color="${c.lightHot}"/><stop offset=".3" stop-color="${c.lightMid}"/><stop offset=".72" stop-color="${c.lightDeep}"/>
  <stop offset="1" stop-color="${c.stage}"/></radialGradient>`;
const ground = `<defs>${light}</defs><rect width="1024" height="1024" fill="url(#light)"/>`;

// Android crops an adaptive icon to the middle 66%, so its mark is smaller. The splash is drawn on the stage color, as is the iOS dark icon.
const files: Record<string, string> = {
  "icon.png": ground + mark(c.onPhoto),
  "icon-dark.png": `<defs>${light}</defs><rect width="1024" height="1024" fill="${c.stage}"/>${mark("url(#light)")}`,
  "icon-tinted.png": `<rect width="1024" height="1024" fill="#000"/>${mark("#fff")}`,
  "adaptive-background.png": ground,
  "adaptive-foreground.png": mark(c.onPhoto, 0.62),
  "adaptive-monochrome.png": mark("#fff", 0.62),
  "notification.png": mark("#fff", 1.3),
  // The site's icon on a phone's home screen, which has to be a PNG.
  "../../../src/web/icons/touch.png": ground + mark(c.onPhoto),
  // One person, waiting: the app's opening has the other two turn up.
  "splash.png": mark(c.onPhoto, 1, [MARK.heads[1]]),
};

const browser = await chromium.launch();
for (const [name, body] of Object.entries(files)) {
  const side = name === "notification.png" ? 96 : name.endsWith("touch.png") ? 180 : 1024;
  const page = await browser.newPage({ viewport: { width: side, height: side } });
  await page.setContent(
    `<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 1024 1024" style="display:block">${body}</svg></body>`,
  );
  await page.screenshot({ path: path.join(import.meta.dirname, "../assets", name), omitBackground: true });
  await page.close();
}
await browser.close();
