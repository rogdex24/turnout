/** Draws a slide of the picks for Instagram (DESIGN.md, The picks as slides). Type and one light, never a picture. */
import "@fontsource-variable/inter";
import { MARK } from "../../../utils/markShape";
import type { EditionsResponse } from "../types";
import { fitText, type Slide } from "./post-kit";

export type SlideColors = EditionsResponse["colors"];

export const WIDTH = 1080;
export const HEIGHT = 1350;
/** The words stay in the middle square, and clear of the 34 px that the profile grid takes from each side. */
const LEFT = 84;
const ROOM = WIDTH - 2 * LEFT;
const TOP = 135;
const BOTTOM = 1215;
/** The line between the title and the facts. It is at one height on every slide, so a swipe changes only the words. */
const TEAR = 700;
/** The middle of the light, under the slide, so that only its rim shows and no word stands on it. */
const LIGHT = 1800;

const FAMILY = '"Inter Variable", system-ui, "Noto Sans Telugu", "Noto Sans Devanagari", sans-serif';
/** These scripts have marks above and below the letters: they need more height and no tightening. */
const TALL = /[\u0600-\u06ff\u0900-\u0dff]/;

const fade = (color: string, alpha: number) =>
  `${color}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0")}`;

type Style = { weight: number; max: number; min: number; lead: number; color: string };

function painter(context: CanvasRenderingContext2D) {
  const use = (text: string, weight: number, size: number) => {
    context.font = `${weight} ${size}px ${FAMILY}`;
    context.letterSpacing = weight >= 800 && !TALL.test(text) ? `${-0.035 * size}px` : "0px";
  };
  const fit = (text: string, height: number, { weight, max, min, lead }: Style) => {
    const leading = TALL.test(text) ? Math.max(lead, 1.4) : lead;
    const fitted = fitText(text, { width: ROOM, height }, { max, min, lead: leading }, (line, size) => {
      use(line, weight, size);
      return context.measureText(line).width;
    });
    return { ...fitted, step: fitted.size * leading };
  };
  /** Writes the text from `y` down, or up from it, and gives the height it took. */
  const write = (text: string, y: number, height: number, style: Style, up = false): number => {
    const { size, lines, step } = fit(text, height, style);
    const top = up ? y - lines.length * step : y;
    use(text, style.weight, size);
    context.fillStyle = style.color;
    // Every line has its letters in the middle of its own step.
    lines.forEach((line, index) => {
      context.fillText(line, LEFT, top + index * step + step / 2 + size * 0.36);
    });
    return lines.length * step;
  };
  return { use, write };
}

/** The app's engraved lines: one wave that goes on over all the slides. */
function engrave(context: CanvasRenderingContext2D, index: number, { hot, mid }: SlideColors): void {
  const light = context.createRadialGradient(WIDTH / 2, LIGHT, 0, WIDTH / 2, LIGHT, 700);
  light.addColorStop(0.65, hot);
  light.addColorStop(0.83, fade(mid, 0.5));
  light.addColorStop(1, fade(mid, 0));
  context.strokeStyle = light;
  context.lineWidth = 2;
  for (let y = 1060; y < HEIGHT + 60; y += 22) {
    context.beginPath();
    for (let x = -10; x <= WIDTH + 10; x += 10) {
      const along = (x + index * WIDTH) / WIDTH;
      context.lineTo(x, y + 26 * Math.sin(along * 5.2 + Math.sin(y / 190) * 1.4));
    }
    context.stroke();
  }
}

function drawMark(context: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  // The part of the shape's grid that holds the mark (MARK_BOX).
  const scale = size / 656;
  context.save();
  context.translate(x - 184 * scale, y - 192 * scale);
  context.scale(scale, scale);
  context.beginPath();
  for (const head of MARK.heads) {
    context.moveTo(head + MARK.head.r, MARK.head.y);
    context.arc(head, MARK.head.y, MARK.head.r, 0, 2 * Math.PI);
  }
  context.roundRect(MARK.body.x, MARK.body.y, MARK.body.width, MARK.body.height, MARK.body.r);
  context.fill();
  context.restore();
}

function draw(context: CanvasRenderingContext2D, slide: Slide, index: number, colors: SlideColors): void {
  const { stage, ink, muted, hot, mid } = colors;
  const soft = fade(ink, 0.86);
  context.fillStyle = stage;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  const glow = context.createRadialGradient(WIDTH / 2, LIGHT, 0, WIDTH / 2, LIGHT, 860);
  glow.addColorStop(0.5, hot);
  glow.addColorStop(0.58, mid);
  glow.addColorStop(0.72, fade(mid, 0.3));
  glow.addColorStop(1, fade(mid, 0));
  context.fillStyle = glow;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  engrave(context, index, colors);

  const { use, write } = painter(context);
  context.fillStyle = ink;
  drawMark(context, LEFT, TOP, 60);
  use("Turnout", 600, 40);
  context.fillText("Turnout", LEFT + 76, TOP + 44);
  if (slide.count) {
    context.fillStyle = muted;
    context.fillText(slide.count, LEFT + ROOM - context.measureText(slide.count).width, TOP + 44);
  }

  write(slide.title, TEAR - 52, TEAR - 52 - (TOP + 88), { weight: 900, max: 176, min: 44, lead: 1, color: ink }, true);

  context.strokeStyle = fade(ink, 0.42);
  context.lineWidth = 4;
  context.setLineDash([14, 14]);
  context.beginPath();
  context.moveTo(LEFT, TEAR);
  context.lineTo(LEFT + ROOM, TEAR);
  context.stroke();
  context.setLineDash([]);

  let y = TEAR + 40;
  // Five lines at the smallest: nobody can tap an address in a picture, so the longest one has to be there whole.
  y += write(slide.lead, y, 240, { weight: 700, max: 56, min: 40, lead: 1.2, color: ink }) + 12;
  for (const fact of slide.facts) y += write(fact, y, 110, { weight: 500, max: 44, min: 38, lead: 1.25, color: ink });
  y += 28;
  for (const title of slide.list) y += write(title, y, 54, { weight: 400, max: 38, min: 38, lead: 1.4, color: soft });
  if (slide.small) write(slide.small, y, BOTTOM - y, { weight: 400, max: 42, min: 36, lead: 1.3, color: soft });
}

/** The slide as a PNG of 1080 by 1350. */
export async function slidePng(slide: Slide, index: number, colors: SlideColors): Promise<Blob> {
  // A canvas does not wait for a font. A font that fails leaves the system's.
  const words = [slide.title, slide.lead, slide.small, ...slide.facts, ...slide.list].join(" ");
  await document.fonts.load(`900 40px "Inter Variable"`, words).catch(() => []);
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (context) draw(context, slide, index, colors);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (context && blob ? resolve(blob) : reject(new Error("The browser could not draw the slides."))), "image/png");
  });
}
