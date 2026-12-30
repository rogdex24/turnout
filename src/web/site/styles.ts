/**
 * The listing, category, area and event pages: arrangement only. Every color, size, radius, shadow and type style is a token
 * from the generated DESIGN.md block (src/web/map/tokens.ts), the same ones the map uses, and the chrome (brand, switch, pill,
 * buttons) comes from src/web/ui/chrome.ts. The page is a plain document that works without JavaScript.
 */
import { hoverTint } from "@web/ui/chrome";
import { LAYOUT } from "../map/layout.js";

export function siteCss(): string {
  return `* { box-sizing: border-box; }
body.site { margin: 0; background: var(--bg); color: var(--ink); font: var(--weight-body) var(--font-body); }
:where(.site) a { color: inherit; }
.page { max-width: calc(var(--spacing-8) * 20); margin: 0 auto; padding: 0 var(--spacing-4); }
.site-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-2); padding: var(--spacing-3) 0 var(--spacing-4); }
.site-head .grow { flex: 1; }
h1 { font: var(--weight-heading) var(--font-heading); margin: var(--spacing-2) 0 var(--spacing-1); text-wrap: balance; overflow-wrap: anywhere; }
.front h1, .headline { font: var(--weight-display) var(--font-display); letter-spacing: -.01em; }
.lede { margin: 0 0 var(--spacing-4); color: var(--muted-foreground); font: var(--weight-meta) var(--font-meta); }
.filters { display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--spacing-8) * 4.5), 1fr)); align-items: end; gap: var(--spacing-3) var(--spacing-4); margin: 0 0 var(--spacing-3); padding: var(--spacing-4); background: var(--surface); border-radius: var(--rounded-card); box-shadow: var(--e1), 0 0 0 1px var(--line); }
.filters label { display: grid; min-width: 0; gap: var(--spacing-1); font: var(--weight-meta) var(--font-meta); color: var(--muted-foreground); }
.filters label.check { display: flex; align-items: center; gap: var(--spacing-2); color: var(--ink); min-height: var(--control-height); }
.filters select, .filters input:not([type="checkbox"]) { height: var(--control-height); width: 100%; min-width: 0; padding: 0 var(--spacing-3); border: 1px solid var(--tile-edge); border-radius: var(--rounded-sm); background: var(--surface); color: var(--ink); font: var(--weight-body) var(--font-body); }
.filters input[type="checkbox"] { width: var(--spacing-4); height: var(--spacing-4); accent-color: var(--primary); }
.filters select:focus-visible, .filters input:focus-visible, .filters button:focus-visible { outline: var(--ring-focus) solid var(--primary); outline-offset: var(--ring-offset); }
.filters .actions { grid-column: 1 / -1; margin: 0; }
.choices { display: grid; gap: var(--spacing-2); margin: 0 0 var(--spacing-5); }
.choices + :is(.on, .band) { margin-top: calc(var(--spacing-2) * -1); }
/* The row is as high as the pills' touch area, because what scrolls also clips. */
.quick { display: flex; align-items: center; gap: var(--spacing-2); min-width: 0; min-height: var(--hit); margin: 0 calc(var(--spacing-4) * -1); padding: 0 var(--spacing-4); overflow-x: auto; overscroll-behavior-x: contain; scroll-padding-inline: var(--spacing-8); scrollbar-width: none; }
.choices .pill { flex: none; padding: 0 var(--spacing-3); }
.quick .pill:focus-visible { outline-offset: calc(var(--ring-offset) * -1); }
.quick .pill[aria-current="page"] { scroll-initial-target: nearest; }
.more summary { list-style: none; user-select: none; }
.more summary::-webkit-details-marker { display: none; }
.more .filters { margin: var(--spacing-2) 0 0; }
/* Where the browser lets the form leave its summary, Filters stands at the end of the row and the form under the whole of it. */
@supports selector(::details-content) {
  .choices { grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0 var(--spacing-2); }
  .quick { margin-right: 0; padding-right: 0; }
  .more { display: contents; }
  .more::details-content { grid-column: 1 / -1; min-width: 0; }
}
.on { display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-2); margin: 0 0 var(--spacing-5); }
.on .pill { background: none; box-shadow: none; }
.band { display: flex; align-items: center; gap: var(--spacing-3); margin: 0 0 var(--spacing-5); text-decoration: none; }
.band .meta { font-variant-numeric: tabular-nums; }
.band:focus-visible { outline: var(--ring-focus) solid var(--primary); outline-offset: var(--ring-offset); }
.band > span { display: grid; flex: 1; min-width: 0; }
.day { display: grid; gap: var(--spacing-2); padding-bottom: var(--spacing-6); }
.day h2 { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--spacing-2); margin: 0; font: var(--weight-title) var(--font-title); }
.card.event { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--spacing-3); padding: var(--spacing-2) var(--spacing-2) var(--spacing-2) var(--spacing-4); }
.event > div { display: grid; align-content: center; gap: var(--spacing-1); }
.event h3 { margin: 0; font: var(--weight-title) var(--font-body); }
.event h3 a { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; text-decoration: none; touch-action: manipulation; }
/* The link covers the card, the picture too. */
.event h3 a::after { content: ""; position: absolute; z-index: 1; inset: 0; border-radius: var(--rounded-card); }
.event h3 a:focus-visible { outline: var(--ring-focus) solid var(--primary); outline-offset: var(--ring-offset); border-radius: var(--rounded-xs); }
.event .at { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.picture { position: relative; align-self: center; display: grid; place-items: center; overflow: hidden; width: var(--event-picture-size); height: var(--event-picture-size); border-radius: var(--rounded-sm); background: var(--ph-2); }
.picture .i { opacity: .85; }
/* Sized by its limits and not by a width: a picture that fails then leaves no broken mark over the icon, with no script to take it away. */
.picture img, .cover img { position: absolute; inset: 0; min-width: 100%; max-width: 100%; min-height: 100%; max-height: 100%; object-fit: cover; }
.nothing { display: grid; justify-items: start; gap: var(--spacing-4); padding: var(--spacing-4) 0; }
.nothing p { margin: 0; }
.listing { display: grid; gap: var(--spacing-2); padding-bottom: var(--spacing-4); }
.card { padding: var(--spacing-3) var(--spacing-4); background: var(--surface); border-radius: var(--rounded-card); box-shadow: var(--e1), 0 0 0 1px var(--line); transition: background-color var(--motion-fast) var(--ease-out); }
@media (hover: hover) { .card:hover { background: ${hoverTint}; } }
.card h2 { margin: 0 0 var(--spacing-1); font: var(--weight-title) var(--font-body); }
.card h2 a { text-decoration: none; }
.card h2 a:hover { text-decoration: underline; }
.card h2 a:focus-visible { outline: var(--ring-focus) solid var(--primary); outline-offset: var(--ring-offset); border-radius: var(--rounded-xs); }
.card p { margin: 0; font-variant-numeric: tabular-nums; }
.m-date { color: var(--ink); font-weight: var(--weight-control); }
.m-price { color: var(--primary); font-weight: var(--weight-control); font-variant-numeric: tabular-nums; }
.m-cat { display: inline-flex; align-items: center; gap: var(--spacing-1); vertical-align: bottom; }
.view { display: block; width: 100%; height: auto; aspect-ratio: 3 / 2; object-fit: cover; border-radius: var(--rounded-card); }
.card .view { margin-bottom: var(--spacing-3); }
.card.place .lede { margin: 0 0 var(--spacing-1); }
.picks { margin: 0; padding-left: 0; list-style: none; }
.card .pick { display: flex; gap: var(--spacing-3); margin-bottom: var(--spacing-2); }
.pick-number { color: var(--muted-foreground); font-weight: var(--weight-control); }
.empty { color: var(--muted-foreground); }
.back { margin: 0 0 var(--spacing-2); }
dl { display: grid; grid-template-columns: max-content 1fr; gap: var(--spacing-2) var(--spacing-4); }
dl, .facts { margin: var(--spacing-4) 0; padding: var(--spacing-4); background: var(--surface); border-radius: var(--rounded-card); box-shadow: var(--e1), 0 0 0 1px var(--line); }
dt { color: var(--muted-foreground); font: var(--weight-meta) var(--font-meta); padding-top: var(--spacing-1); }
dd { margin: 0; font-variant-numeric: tabular-nums; }
dd p { margin: 0 0 var(--spacing-1); max-width: 65ch; }
.description { white-space: pre-line; max-width: 65ch; overflow-wrap: anywhere; }
.cover { margin: 0 0 var(--spacing-4); }
.cover div { position: relative; overflow: hidden; width: 100%; aspect-ratio: 3 / 2; margin-bottom: var(--spacing-1); border-radius: var(--rounded-card); background: var(--ph-2); }
/* A laptop is wide and low: at its full height the picture would push the button out of the first screen. */
@media (min-width: ${LAYOUT.phoneBelow}px) { .cover div { max-height: 40vh; } }
.essentials { display: grid; gap: var(--spacing-1); margin: var(--spacing-3) 0 var(--spacing-4); overflow-wrap: anywhere; }
.essentials p { margin: 0; font-variant-numeric: tabular-nums; }
/* On the baseline of the price beside it, which is larger. */
.essentials .m-cat { display: inline; }
.essentials .cat-icon { display: inline-block; margin-right: var(--spacing-1); vertical-align: text-bottom; }
.essentials > p:not(.meta) { font: var(--weight-title) var(--font-title); }
.way { min-width: 0; }
.way .button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tickets { display: grid; gap: var(--spacing-2); list-style: none; }
.tickets li { display: flex; justify-content: space-between; gap: var(--spacing-4); font-variant-numeric: tabular-nums; }
.tickets span:first-child { min-width: 0; overflow-wrap: anywhere; }
.tickets span:last-child { flex: none; font-weight: var(--weight-control); }
.section-heading + :is(dl, .facts, .description) { margin-top: 0; }
.facts p { margin: 0; max-width: 65ch; }
.facts p + p { margin-top: var(--spacing-2); }
.facts details, .facts > .link { margin-bottom: calc(var(--spacing-3) * -1); }
.facts summary { cursor: pointer; list-style: none; }
.facts summary::-webkit-details-marker { display: none; }
.facts [open] summary .i { transform: scaleY(-1); }
.section-heading { margin: var(--spacing-6) 0 var(--spacing-2); font: var(--weight-title) var(--font-body); }
.card .lede { margin: var(--spacing-1) 0 0; }
.actions { display: flex; flex-wrap: wrap; gap: var(--spacing-2); align-items: center; margin: var(--spacing-4) 0; }
.app-status { display: grid; gap: var(--spacing-2); max-width: calc(var(--spacing-8) * 10); margin: var(--spacing-4) 0; }
.ask { display: grid; gap: var(--spacing-6); margin: var(--spacing-6) 0 0; }
.ask .answer { display: grid; gap: var(--spacing-3); padding-bottom: var(--spacing-6); border-bottom: 1px solid var(--line); }
.ask .answer .section-heading { margin: 0; }
.ask p { margin: 0; }
.ask h2:focus, .summary:focus { outline: none; }
.field { display: grid; gap: var(--spacing-1); }
.field label { font: var(--weight-control) var(--font-control); }
.field label .meta { font: var(--weight-meta) var(--font-meta); }
.field input:not([type="checkbox"]), .field textarea { width: 100%; min-height: var(--hit); margin-top: var(--spacing-1); padding: var(--spacing-2) var(--spacing-3); border: 1px solid var(--tile-edge); border-radius: var(--rounded-sm); background: var(--surface); color: var(--ink); font: var(--weight-body) var(--font-body); }
.field textarea { resize: vertical; }
.field :is(input, textarea)[aria-invalid="true"] { border-color: var(--danger); }
.field label.check { display: flex; align-items: center; gap: var(--spacing-3); min-height: var(--hit); font: var(--weight-body) var(--font-body); }
.field input[type="checkbox"] { flex: none; width: calc(var(--spacing-1) * 5); height: calc(var(--spacing-1) * 5); margin: 0; accent-color: var(--primary); }
.field :is(input, textarea):focus-visible { outline: var(--ring-focus) solid var(--primary); outline-offset: var(--ring-offset); }
.fault { color: var(--danger); font: var(--weight-control) var(--font-control); }
.summary { margin: var(--spacing-4) 0 0; }
.summary ul { margin: var(--spacing-1) 0 0; padding-left: var(--spacing-4); }
.trap { position: absolute; left: -9999px; }
.read { padding: var(--spacing-4); overflow-wrap: anywhere; }
.read h3 { margin: 0 0 var(--spacing-1); font: var(--weight-title) var(--font-body); }
.read ul { display: grid; gap: var(--spacing-1); margin: var(--spacing-1) 0 0; padding: 0; list-style: none; font-variant-numeric: tabular-nums; }
.read .note { font: var(--weight-control) var(--font-control); }
.read * + .note { margin-top: var(--spacing-2); }
.read :not(.note) + .note { margin-top: var(--spacing-3); padding-top: var(--spacing-3); border-top: 1px solid var(--line); }
@media (prefers-reduced-motion: no-preference) {
  .read, .read > * { animation: arrive var(--motion-base) var(--ease-out) backwards; }
  .read > :nth-child(1) { animation-delay: var(--motion-fast); }
  .read > :nth-child(2) { animation-delay: calc(var(--motion-fast) * 2); }
  .read > :nth-child(n + 3) { animation-delay: calc(var(--motion-fast) * 3); }
}
@keyframes arrive { from { opacity: 0; transform: translateY(var(--spacing-2)); } }
.address { margin: 0 0 var(--spacing-4); overflow-wrap: anywhere; }
dl.sent { grid-template-columns: 1fr; gap: var(--spacing-4); overflow-wrap: anywhere; }
.foot { padding-top: var(--spacing-6); padding-bottom: var(--spacing-6); color: var(--muted-foreground); font: var(--weight-meta) var(--font-meta); }
.pill, .button, .link, .card h2 a { touch-action: manipulation; }
@media (max-width: ${LAYOUT.phoneBelow - 1}px) {
  /* The last pill in sight fades out, so the row reads as one that goes on. */
  @supports selector(::details-content) { .quick { padding-right: var(--spacing-6); mask-image: linear-gradient(to left, transparent, black var(--spacing-6)); } } }
/* Once the main button has left the top of a phone's screen, the same link stands at the foot. Its place in the page stays, so nothing moves. */
@media (max-width: ${LAYOUT.phoneBelow - 1}px) {
  .way { flex: 1 0 100%; }
  .way .button { width: 100%; }
  .going > .button { flex: 1; padding: 0 var(--spacing-2); white-space: nowrap; }
  @supports (animation-timeline: view()) {
  .docks { height: var(--button-primary-height); view-timeline: --way; }
  .docks > div { animation: dock step-end both; animation-timeline: --way; animation-range: exit 0% exit 100%; }
  html:has(.docks) { scroll-padding-bottom: calc(var(--button-primary-height) + var(--spacing-8)); }
  .site:has(.docks) .foot { padding-bottom: calc(var(--button-primary-height) + var(--spacing-8) + var(--spacing-6)); } } }
@keyframes dock { to { position: fixed; z-index: 2; right: 0; bottom: 0; left: 0; padding: var(--spacing-3) var(--spacing-4); background: var(--bg); box-shadow: 0 0 0 1px var(--line); } }
@media (prefers-reduced-motion: reduce) { .card, .pill, .button, .view-switch a { transition: none; } }
`;
}
