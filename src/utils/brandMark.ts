/**
 * The mark on its tile, as the app's icon has it (apps/mobile/scripts/build-icons.ts): the T in ivory over the one light, on the 0.3
 * corner of the map's marker tile. The colors are the app's in DESIGN.md, so the public favicon, the admin's and the app cannot drift.
 */
import { readDesignFront } from "./design.js";
import { MARK } from "./markShape.js";

export function markSvg(attrs = ""): string {
  const { colors } = readDesignFront();
  const { size, head, heads, body } = MARK;
  const stops = [
    ["0", "light-hot"],
    [".3", "light-mid"],
    [".72", "light-deep"],
    ["1", "stage"],
  ];
  return (
    `<svg ${attrs} viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg">` +
    `<radialGradient id="light" cx=".5" cy="1.04" r="1.08">${stops.map(([at, name]) => `<stop offset="${at}" stop-color="${colors[`app-${name}`]}"/>`).join("")}</radialGradient>` +
    `<rect width="${size}" height="${size}" rx="${size * 0.3}" fill="url(#light)"/>` +
    `<g fill="${colors["app-on-photo"]}" transform="translate(0 -8)">${heads.map((x) => `<circle cx="${x}" cy="${head.y}" r="${head.r}"/>`).join("")}` +
    `<rect x="${body.x}" y="${body.y}" width="${body.width}" height="${body.height}" rx="${body.r}"/></g></svg>`
  );
}
