import fs from "node:fs";
import { markSvg } from "../utils/brandMark.js";

/**
 * The favicon and touch icon, and their links. The mark's geometry is in
 * utils/brandMark.ts and its colors come from DESIGN.md, so the public favicon
 * and the admin's cannot drift apart.
 */

export const faviconSvg = (): string => markSvg();

export function faviconResponse(): Response {
  return new Response(faviconSvg(), {
    headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=86400" },
  });
}

/** The same mark for a phone's home screen, which takes no SVG. Drawn by apps/mobile/scripts/build-icons.ts. */
const TOUCH_ICON = new Uint8Array(fs.readFileSync(new URL("./icons/touch.png", import.meta.url)));

export function touchIconResponse(): Response {
  return new Response(TOUCH_ICON, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
}

/** Put in every page's head. */
export const FAVICON_LINK = `<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">`;
