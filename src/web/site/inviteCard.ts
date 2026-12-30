/**
 * The CSS and the script of the invite on /i/<id> (DESIGN.md, Mobile app, The invite on the web). It is the app's card
 * (apps/mobile/src/ui/fx/InviteCard.tsx) drawn without a canvas: the same ratio, tear line, bites, light and engraved lines, always in
 * the dark stage colors. Printed on that page only.
 */
import { inviteName, readInvite } from "@turnout/contract/inviteLink";
import { readDesignFront } from "../../utils/design.js";
import { MARK } from "../../utils/markShape.js";

/** Height over width, and where the tear line crosses, from the top: the app's `CARD_RATIO` and `TEAR`. */
const RATIO = 1.42;
const TEAR = 76;
const WIDTH = 280;
const HEIGHT = Math.round(WIDTH * RATIO);

/** The app's foil: fine lines that lie across the card in one slow wave. Each is a few curves through points of the wave. */
function engravedLines(): string {
  const steps = 6;
  const dx = WIDTH / steps;
  const wave = (x: number, y: number) => 13 * Math.sin((x / WIDTH) * 7 + Math.sin((y / WIDTH) * 5) * 1.4);
  const slope = (x: number, y: number) => (wave(x + 1, y) - wave(x - 1, y)) / 2;
  const n = (value: number) => value.toFixed(1);
  let path = "";
  for (let y = -12; y < HEIGHT + 24; y += 11.7) {
    path += `M0 ${n(y + wave(0, y))}`;
    for (let i = 0; i < steps; i++) {
      const [from, to] = [i * dx, (i + 1) * dx];
      const [a, b] = [y + wave(from, y), y + wave(to, y)];
      path += `C${n(from + dx / 3)} ${n(a + (slope(from, y) * dx) / 3)} ${n(to - dx / 3)} ${n(b - (slope(to, y) * dx) / 3)} ${n(to)} ${n(b)}`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" preserveAspectRatio="none"><path d="${path}" fill="none" stroke="black" stroke-width="2"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** A round bite out of each side at the tear line. Two halves, so it needs no mask-composite, which older phones lack. */
const bites = (radius: number) => {
  const half = (side: string) =>
    `radial-gradient(circle ${radius}px at ${side} ${TEAR}%, transparent calc(100% - .5px), black) ${side} / 51% 100% no-repeat`;
  return `-webkit-mask: ${half("0")}, ${half("100%")}; mask: ${half("0")}, ${half("100%")};`;
};

/** The crescent of the site's mark on its own, one em wide, with the cut left clear. */
const crescent = () => {
  const { moon, cut } = MARK;
  const em = (value: number) => `${(value / (moon.r * 2)).toFixed(3)}em`;
  return `width: 1em; height: 1em; border-radius: 50%; background: radial-gradient(circle ${em(cut.r)} at ${em(cut.cx - moon.cx + moon.r)} ${em(cut.cy - moon.cy + moon.r)}, transparent 98%, currentColor);`;
};

let cached: string | null = null;

export function inviteCss(): string {
  if (cached) return cached;
  const token = (name: string) => readDesignFront().colors[`app-${name}`]!; // the app's colors are always in DESIGN.md
  const [hot, mid, deep, ground, stage, ink] = ["light-hot", "light-mid", "light-deep", "stage-raised", "stage", "on-photo"].map(token);
  // The alpha is written into the hex: a browser with no color-mix() would drop every background of the card.
  const fade = (color: string | undefined, pct: number) =>
    `${color}${Math.round(pct * 2.55)
      .toString(16)
      .padStart(2, "0")}`;
  cached = `.invite { --w: min(72vw, ${WIDTH}px); display: grid; justify-items: center; gap: var(--spacing-3); margin: var(--spacing-3) 0 var(--spacing-8); text-align: center; }
.invite > p { max-width: 42ch; margin: 0; text-wrap: balance; }
.invite > .button { position: relative; }
.invite-scene { position: relative; width: var(--w); margin: var(--spacing-2) 0 var(--spacing-8); perspective: 900px; }
/* The weight of the paper: the card stands off the page, and its shadow turns with it. */
.invite-card::before { content: ""; position: absolute; inset: 14% 3% -5%; border-radius: 26px; background: ${stage}; opacity: .55; filter: blur(26px); }
.invite-card { position: relative; display: grid; aspect-ratio: 1 / ${RATIO}; transform-style: preserve-3d; transform: rotateZ(-2deg); }
.invite-face { grid-area: 1 / 1; display: grid; padding: 1.4px; border-radius: 26px; ${bites(12)}
  -webkit-backface-visibility: hidden; backface-visibility: hidden; text-align: left; color: ${ink};
  background: linear-gradient(160deg, ${fade(hot, 90)}, ${fade(ink, 30)} 30%, ${fade(ink, 22)} 62%, ${mid}), ${ground}; }
.invite-back { transform: rotateY(180deg); -webkit-user-select: none; user-select: none; }
.invite-paper { position: relative; display: grid; grid-template-rows: ${TEAR}fr ${100 - TEAR}fr; min-width: 0; overflow: hidden; border-radius: 24.6px; ${bites(13.4)}
  background: radial-gradient(105% 62% at 50% 112%, ${mid} 6%, ${fade(mid, 52)} 34%, ${fade(mid, 14)} 66%, transparent), linear-gradient(${ground}, ${deep} 74%); }
/* The foil: the lines are cut out of a light that stands at the foot and crosses the card from its top right. */
.invite-foil { position: absolute; inset: 0; overflow: hidden; --lines: ${engravedLines()} 0 0 / 100% 100%; -webkit-mask: var(--lines); mask: var(--lines);
  background: radial-gradient(100% 46% at 50% 108%, ${fade(hot, 52)}, transparent), linear-gradient(118deg, ${fade(hot, 5)} 28%, ${fade(hot, 44)} 58%, ${fade(hot, 16)} 78%, ${fade(hot, 8)}); }
/* The one light that passes, once: it runs along the lines, glows under the words and colors the name as it crosses it. At rest it is not there. */
.invite-light { position: absolute; inset: -10% 20%; opacity: 0; background: linear-gradient(90deg, transparent, ${hot} 45%, ${hot} 58%, transparent); transform: translateX(150%) skewX(-18deg); }
.invite-paper > .invite-light { background: linear-gradient(90deg, transparent, ${fade(hot, 40)} 45%, ${fade(hot, 40)} 58%, transparent); }
.invite-paper > .invite-ink { background: linear-gradient(90deg, transparent, ${hot} 40%, ${hot} 62%, transparent); mix-blend-mode: multiply; }
.invite-body, .invite-stub { position: relative; min-width: 0; padding: 0 calc(var(--w) * .07); overflow-wrap: anywhere; }
.invite-body { display: flex; flex-direction: column; justify-content: space-between; gap: var(--spacing-4); padding-top: calc(var(--w) * .07); padding-bottom: var(--spacing-3); }
.invite-top, .invite-back .invite-stub { display: flex; align-items: center; justify-content: space-between; font: var(--weight-label) var(--font-label); }
.invite-stub { display: flex; flex-direction: column; justify-content: center; gap: 2px; padding-top: var(--spacing-2); padding-bottom: var(--spacing-3); }
.invite-back .invite-stub { flex-direction: row; }
.invite-stub::before { content: ""; position: absolute; top: -1px; left: 20px; right: 20px; height: 1.5px; background: repeating-linear-gradient(90deg, ${fade(ink, 42)} 0 5px, transparent 5px 11px); }
/* The words stand in a little of the card's own dark, so a bright line behind them never takes a letter away. */
.invite-card p { margin: 0; text-shadow: 0 0 2px ${deep}, 0 0 4px ${deep}, 0 0 9px ${deep}; font: var(--weight-meta) var(--font-meta); font-variant-numeric: tabular-nums; }
.invite-card .invite-name { text-shadow: none; margin: 2px 0 var(--spacing-2) -.04em; font-weight: 900; font-size: var(--invite-size, calc(var(--w) * .34)); line-height: var(--invite-line, .92); letter-spacing: -.035em; text-transform: uppercase; }
.invite-card .invite-title { font: 600 var(--size-control)/var(--leading-control) var(--font-family); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.invite-mark { display: block; font-size: 26px; ${crescent()} }
.invite-back .invite-body { align-items: center; justify-content: center; }
.invite-back .invite-mark { font-size: calc(var(--w) * .46); color: ${hot}; }
.invite-back .invite-body::before { content: ""; position: absolute; inset: 0; background: radial-gradient(circle closest-side, ${fade(mid, 50)}, transparent); }
.invite-back .invite-mark { position: relative; }
@media (prefers-reduced-motion: no-preference) {
  .invite-card { animation: invite-turn 1100ms cubic-bezier(.25, .7, .3, 1) 250ms backwards; }
  .invite-light { animation: invite-light 900ms ease-out 800ms backwards; }
}
@keyframes invite-turn { from { transform: rotateZ(-5deg) rotateY(-180deg) scale(.94); } }
@keyframes invite-light { from { opacity: 1; transform: translateX(-150%) skewX(-18deg); } 70% { opacity: 1; } }
`;
  return cached;
}

/**
 * Right after the card, so the names are there before it is first drawn. It reads the part of the address the server never gets, writes
 * the names as text and sizes the name to its box: whole words, and two lines of a word that would be too small to stand on the card.
 * A script that stacks its marks takes the line height of its own font. It stores nothing and sends nothing.
 */
export const INVITE_JS = `(()=>{
const nameOf=${inviteName.toString()},read=${readInvite.toString()};
const to=document.getElementById("invite-to"),from=document.getElementById("invite-from"),box=to.parentElement;
const fit=()=>{
const w=box.clientWidth;let size=Math.floor(w*.4),least=Math.max(14,w*.075);
box.style.setProperty("--invite-line",/^[\\u0000-\\u024f\\u2019]*$/.test(to.textContent)?".92":"normal");
box.style.overflowWrap="normal";
do box.style.setProperty("--invite-size",size+"px");
while((box.scrollWidth>w||box.offsetHeight>w*.7)&&--size>=least);
if(size<least){box.style.overflowWrap="";box.style.setProperty("--invite-size",Math.max(14,w*.105)+"px")}
};
const show=()=>{const names=read(location.hash,nameOf);to.textContent=names.to??"You";from.textContent=names.from??"Somebody";fit()};
show();addEventListener("hashchange",show);addEventListener("resize",fit);document.fonts?.ready.then(fit);
})()`;
