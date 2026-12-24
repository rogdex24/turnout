import { iconCategory } from "@turnout/contract/category";
import { colors } from "@turnout/design-tokens";
import { View } from "react-native";
import { CATEGORY_GLYPH } from "./CategoryIcon";
import { cn } from "./cn";
import { fade, LIGHT } from "./fx/light";

const c = colors.dark;
const [hot, mid] = LIGHT;

/** The three grounds of the palette, each with the color its lines and its light are drawn in: rust, warm gray and clay. */
const RUST = { ground: c.posterComedy, line: hot, glow: mid } as const;
const GRAY = { ground: c.posterMusic, line: c.onPhoto, glow: c.outline } as const;
const CLAY = { ground: c.posterTheatre, line: hot, glow: c.lip } as const;
type Ground = typeof RUST | typeof GRAY | typeof CLAY;
const GROUNDS: Record<string, Ground> = { comedy: RUST, food: RUST, music: GRAY, nightlife: GRAY, sports: GRAY, kids: GRAY };
const groundOf = (category: string): Ground => GROUNDS[category] ?? CLAY;

/** A number that is always the same for the same words, to pick one of several looks. */
export function seedOf(words: string): number {
  let hash = 7;
  for (const letter of words) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) % 9973;
  return hash;
}

/** Where the light stands, as shares of the box: up and to the right, away from where a title starts. */
const PLACES = [
  [80, 20],
  [66, 8],
  [90, 34],
  [54, 4],
] as const;

/** Thin engraved rings around the light, every `gap` dp. */
function rings(at: string, color: string, first: number, gap: number, count: number): string[] {
  return Array.from({ length: count }, (_, i) => {
    const r = first + i * gap;
    const line = fade(color, 0.26 - (i * 0.2) / count);
    const clear = fade(color, 0);
    return `radial-gradient(circle ${r + 2}px at ${at}, ${clear} ${r - 1.2}px, ${line} ${r}px, ${clear} ${r + 1.2}px)`;
  });
}

/** The layers of one poster, the nearest first. Four compositions, four places for the light, two leans and a small drift of the light. */
export function artOf(title: string, category: string): string {
  const { ground: base, line, glow: warm } = groundOf(category);
  const seed = seedOf(title);
  const [x, y] = PLACES[seed % PLACES.length] ?? PLACES[0];
  const at = `${x - 6 + (seed % 13)}% ${y}%`;
  const lean = Math.floor(seed / 16) % 2 === 0 ? 1 : -1;
  const ground = `linear-gradient(${180 + lean * 24}deg, ${base}, ${c.stage} 96%)`;
  const glow = (reach: number, level: number) => `radial-gradient(circle ${reach}px at ${at}, ${fade(warm, level)}, ${fade(warm, 0)})`;
  const layers = [
    // A sun low in the haze, with rings around it.
    () => [...rings(at, line, 58, 20, 7), glow(180, 0.5)],
    // An eclipse: the dark disc with a thin edge of light.
    () => [
      `radial-gradient(circle 150px at ${at}, ${c.stage}, ${c.stage} 43px, ${fade(line, 0.7)} 44.5px, ${fade(warm, 0.4)} 48px, ${fade(warm, 0)} 120px)`,
      ...rings(at, line, 96, 34, 4),
    ],
    // Stage lights: beams that cross the box from above.
    () => [
      `linear-gradient(${180 + lean * 38}deg, ${fade(line, 0)} 30%, ${fade(line, 0.22)} 39%, ${fade(line, 0.05)} 45%, ${fade(line, 0)} 46%)`,
      `linear-gradient(${180 - lean * 30}deg, ${fade(warm, 0)} 20%, ${fade(warm, 0.3)} 36%, ${fade(warm, 0)} 37%)`,
      glow(150, 0.35),
    ],
    // A planet's edge: a dark body with a sharp rim.
    () => [
      `radial-gradient(circle 240px at ${at}, ${fade(c.stage, 0.5)} 92px, ${fade(warm, 0.4)} 116px, ${fade(line, 0.7)} 117.5px, ${fade(line, 0)} 119px)`,
      glow(220, 0.35),
      ...rings(at, line, 150, 26, 3),
    ],
  ][Math.floor(seed / 4) % 4];
  return [...(layers?.() ?? []), ground].join(", ");
}

/**
 * The art of a poster without a photo, drawn on the ground of its category: a composition picked by the title, so two events of one kind do
 * not look the same, and the category's sign as large as the box. Gradients only, so a list of them scrolls freely.
 */
export function PosterArt({ title, category, height }: { title: string; category: string; height: number }) {
  const { line } = groundOf(category);
  const Glyph = CATEGORY_GLYPH[iconCategory(category)];
  const seed = seedOf(title);
  const size = height * 0.82;
  return (
    <View className="absolute inset-0 overflow-hidden" pointerEvents="none" style={{ backgroundImage: artOf(title, category) }}>
      {height > 100 ? (
        <View
          className="absolute"
          style={{
            top: -height * 0.06,
            // The title starts at the left, so the sign stands at the right.
            right: -size * 0.16,
            transform: [{ rotate: `${(seed % 5) * 8 - 12}deg` }],
          }}
        >
          <Glyph size={size} color={fade(line, 0.2)} weight="duotone" duotoneColor={line} duotoneOpacity={0.08} />
        </View>
      ) : null}
    </View>
  );
}

/** The edge of a poster: a hairline of ivory, a little brighter along the top, so a dark poster does not sink into the page. */
export function PosterRim({ className }: { className?: string }) {
  return (
    <View
      className={cn("absolute inset-0", className)}
      pointerEvents="none"
      style={{ boxShadow: `inset 0 1px 0 ${fade(c.onPhoto, 0.22)}, inset 0 0 0 1px ${fade(c.onPhoto, 0.08)}` }}
    />
  );
}
