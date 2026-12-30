import { iconCategory } from "@turnout/contract/category";
import { colors } from "@turnout/design-tokens";
import { View } from "react-native";
import { passport } from "@/copy/passport";
import { areaLabel } from "@/model/eventList";
import { formatEventDay } from "@/model/eventTime";
import { CATEGORY_GLYPH } from "./CategoryIcon";
import { LIGHT } from "./fx/light";
import { Stamp, type StampProps } from "./fx/Stamp";
import { seedOf } from "./PosterArt";
import { Text } from "./primitives/Text";

const [hot, mid] = LIGHT;
const { onPhoto } = colors.dark;
const SIZE = 132;
/** The letters over the sign: their size, and how far their middle stands from the middle of the ring. */
const LETTER = 14;
const REACH = 50;
const DAY = 19;
const BOX = 24;

/** The widths of the display face's capitals as a share of the size, with a little air between two. */
const WIDTHS: Record<string, number> = { I: 0.24, L: 0.4, T: 0.42, F: 0.42, E: 0.43, N: 0.6, M: 0.81, W: 0.83, " ": 0.24 };
const widthOf = (letter: string) => ((WIDTHS[letter] ?? 0.5) + 0.08) * LETTER;

/** Each letter of a word with the angle it stands at, in degrees from the top of the ring. */
export function arc(word: string): { letter: string; at: number }[] {
  const letters = Array.from(word.toUpperCase());
  let gone = -letters.reduce((sum, letter) => sum + widthOf(letter), 0) / 2;
  return letters.map((letter) => {
    const middle = gone + widthOf(letter) / 2;
    gone += widthOf(letter);
    return { letter, at: (middle / REACH) * (180 / Math.PI) };
  });
}

/** The lean of an event's stamp, from -8 to 8 degrees. Always the same for one event. */
export const tiltOf = (eventId: string): number => (seedOf(eventId) % 17) - 8;

export interface EveningStampProps extends Pick<StampProps, "fresh" | "lit" | "delay" | "onLand" | "testID"> {
  eventId: string;
  category: string;
  area: string;
  /** The day of the event in India, `YYYY-MM-DD`. */
  day: string;
}

/** The stamp of one evening: the area along the top of the ring, the sign of its kind, and the day. Made of what is stored about the event. */
export function EveningStamp({ eventId, category, area, day, lit = false, ...stamp }: EveningStampProps) {
  const Glyph = CATEGORY_GLYPH[iconCategory(category)];
  const ink = lit ? hot : onPhoto;
  const face = "font-display font-extrabold uppercase text-center";
  return (
    <Stamp size={SIZE} tilt={tiltOf(eventId)} lit={lit} {...stamp}>
      {arc(areaLabel(area) ?? passport.city).map(({ letter, at }, i) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: a letter is where it is in the word
          key={i}
          className="absolute"
          style={{ width: BOX, transform: [{ rotate: `${at}deg` }, { translateY: -REACH }] }}
        >
          <Text allowFontScaling={false} className={face} style={{ color: ink, fontSize: LETTER, lineHeight: LETTER + 2 }}>
            {letter}
          </Text>
        </View>
      ))}
      <Glyph size={46} color={ink} weight="duotone" duotoneColor={lit ? mid : onPhoto} duotoneOpacity={lit ? 0.5 : 0.22} />
      <View className="absolute" style={{ bottom: 15 }}>
        <Text allowFontScaling={false} className={face} style={{ color: ink, fontSize: DAY, lineHeight: DAY + 2 }}>
          {formatEventDay(day).slice(4)}
        </Text>
      </View>
    </Stamp>
  );
}
