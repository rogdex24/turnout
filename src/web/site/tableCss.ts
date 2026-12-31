import { LAYOUT } from "../map/layout.js";
import { inviteCss } from "./inviteCard.js";

/**
 * The pages of the table game (DESIGN.md, A game for the table). The card in the hand is the paper of the invite, with its edge and its
 * engraved light, cut without the stub and the bites. It is still, but for the one light that crosses the word of a round.
 */
export function tableCss(): string {
  return `${inviteCss()}
.hand { --w: 300px; margin: var(--spacing-4) 0 var(--spacing-2); }
.hand .invite-card { aspect-ratio: auto; transform: none; animation: none; }
.hand .invite-card::before { display: none; }
.hand :is(.invite-face, .invite-paper) { -webkit-mask: none; mask: none; }
.hand .invite-paper { grid-template-rows: auto; }
.hand .invite-foil { -webkit-mask-size: 100% 398px; mask-size: 100% 398px; -webkit-mask-repeat: repeat-y; mask-repeat: repeat-y; }
.hand .invite-body { gap: var(--spacing-3); padding-top: var(--spacing-4); padding-bottom: calc(var(--spacing-1) * 5); }
.hand:not(.word) .invite-light { display: none; }
.hand .label { font: var(--weight-label) var(--font-label); }
.hand ul { display: grid; gap: var(--spacing-3); margin: 0; padding: 0; list-style: none; }
.hand li p { font: var(--weight-heading) var(--font-heading); }
.hand li + li { padding-top: var(--spacing-3); border-top: 1px solid color-mix(in srgb, currentColor 22%, transparent); }
.word .invite-body { min-height: calc(var(--spacing-8) * 6); justify-content: space-between; }
.hand .invite-name { font-size: min(calc(var(--spacing-8) * 3.5), calc(76vw / var(--letters) / .78)); line-height: 1; overflow-wrap: normal; }
.game .line { margin: var(--spacing-3) 0 var(--spacing-4); font-size: min(calc(var(--spacing-8) * 2.5), calc(76vw / var(--letters) / .78)); font-weight: 900; line-height: 1; letter-spacing: -.035em; }
.line span { display: block; }
.number { margin: 0; font-weight: 900; font-size: min(calc(var(--spacing-8) * 3), 30vw); line-height: 1; white-space: nowrap; font-variant-numeric: tabular-nums; }
.number span { display: block; margin-bottom: var(--spacing-1); font: var(--weight-title) var(--font-title); }
.sheet { display: grid; gap: var(--spacing-4); margin: var(--spacing-2) 0 var(--spacing-6); }
.sheet p { margin: 0; }
.qr { display: block; width: calc(var(--spacing-8) * 6.5); max-width: 100%; border-radius: var(--rounded-sm); }
.how { display: none; }
.takes { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--spacing-3); margin: var(--spacing-4) 0; }
.takes a { display: grid; place-items: center; height: calc(var(--spacing-8) * 3); border-radius: var(--rounded-card); background: var(--surface); box-shadow: var(--e1), 0 0 0 1px var(--line); font: var(--weight-display) var(--font-display); text-decoration: none; touch-action: manipulation; }
.takes a:focus-visible { outline: var(--ring-focus) solid var(--primary); outline-offset: var(--ring-offset); }
.game h1 { margin-top: 0; }
.game p { max-width: 65ch; }
.game > .meta { margin: 0; }
.game dl { gap: var(--spacing-1) var(--spacing-4); margin: var(--spacing-3) 0 var(--spacing-2); padding: var(--spacing-3) var(--spacing-4); }
.game dt { padding-top: 3px; }
.game .section-heading { margin: var(--spacing-5) 0 var(--spacing-2); }
.game .summary { margin: var(--spacing-3) 0 0; }
.answers { display: grid; grid-template-columns: 1fr 1fr; gap: var(--spacing-2); margin: 0; }
.answers .button { min-width: 0; padding: 0 var(--spacing-2); }
.game details { margin: var(--spacing-3) 0; }
.typed { display: flex; flex-wrap: wrap; gap: var(--spacing-2); }
.typed .button { flex: none; }
.typed input:not([type="checkbox"]) { width: calc(var(--spacing-8) * 4); margin: 0; }
@media (min-width: ${LAYOUT.phoneBelow}px) {
  .sheet { grid-template-columns: 1fr auto; align-items: center; }
  .sheet .qr { grid-column: 2; grid-row: 1 / 3; }
  .sheet .number { align-self: end; }
  .sheet .meta { align-self: start; }
}
@media (prefers-reduced-motion: no-preference) {
  .word .invite-light { animation-delay: 250ms; }
  .word .invite-name { -webkit-mask: linear-gradient(90deg, black 46%, transparent 54%) 0 0 / 280% 100%; mask: linear-gradient(90deg, black 46%, transparent 54%) 0 0 / 280% 100%; animation: word-lit 900ms ease-out 250ms backwards; }
}
/* The soft edge stands where the light does, so the word is read as the light has passed it. */
@keyframes word-lit { from { -webkit-mask-position: 100% 0; mask-position: 100% 0; } }
@media print {
  @page { margin: 16mm; }
  body.site { background: white; color: black; }
  .site-head, .foot, .screen { display: none; }
  .page { max-width: none; padding: 0; }
  .sheet { display: grid; grid-template-columns: 1fr; justify-items: center; gap: 8mm; margin: 0; text-align: center; }
  .sheet .qr { grid-column: auto; grid-row: auto; width: 90mm; }
  .sheet .number { font-size: 40mm; }
  .sheet .number span { font-size: 10mm; line-height: 1.2; }
  .sheet .meta { color: black; font-size: 5mm; line-height: 1.4; }
  .how { display: grid; gap: 4mm; max-width: 150mm; margin: 0; padding-left: 8mm; text-align: left; font-size: 6mm; line-height: 1.4; }
}
`;
}
