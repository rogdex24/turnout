import { colors, displayFaces, gutter, motion } from "@turnout/design-tokens";
import { Image } from "expo-image";
import { useWindowDimensions, View } from "react-native";
import { ZoomFrom, ZoomLink } from "@/screens/event/ZoomLink";
import { CUT, SHADOW } from "@/screens/home/EventCard";
import { TouchCard, TouchLight } from "@/screens/home/TouchCard";
import { fade } from "@/ui/fx/light";
import { EDGE } from "@/ui/IconWell";
import { PosterArt, PosterRim } from "@/ui/PosterArt";
import { Text } from "@/ui/primitives/Text";
import { displayFaceStyle, fitDisplaySize } from "@/ui/textScale";

const { stage, stageRaised, onPhoto } = colors.dark;
const HEIGHT = 124;
const STUB = 76;
const NOTCH = 9;
const TEAR = NOTCH * 2 + 2;
const PAD = 16;
const DASHES = Array.from({ length: 9 }, (_, i) => i);
const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;
/** The words stand at the left, so it is darkest there. A photo can be white under them. */
const SHADE = {
  art: `linear-gradient(90deg, ${fade(stage, 0.66)}, ${fade(stage, 0.42)} 62%, ${fade(stage, 0)})`,
  photo: `linear-gradient(90deg, ${fade(stage, 0.86)}, ${fade(stage, 0.66)} 70%, ${fade(stage, 0.3)})`,
} as const;

/** The strip the stub tears off along, with a bite at its top and its foot. */
function Tear() {
  const cut = (at: string) =>
    `radial-gradient(circle ${NOTCH * 3}px at 50% ${at}, ${fade(stage, 0)} ${NOTCH - 1.2}px, ${CUT} ${NOTCH - 0.4}px, ${CUT} ${NOTCH + 0.4}px, ${stageRaised} ${NOTCH + 1.2}px)`;
  return (
    <View style={{ width: TEAR }}>
      <View style={{ height: NOTCH + 3, backgroundImage: cut("0%") }} />
      <View className="flex-1 items-center justify-between overflow-hidden bg-surface-raised">
        {DASHES.map((dash) => (
          <View key={dash} className="rounded-pill" style={{ width: 1.5, height: 5, backgroundColor: fade(onPhoto, 0.24) }} />
        ))}
      </View>
      <View style={{ height: NOTCH + 3, backgroundImage: cut("100%") }} />
    </View>
  );
}

export interface TicketRowProps {
  eventId: string;
  title: string;
  category: string;
  /** The day, time and place, in one line. */
  line: string;
  /** "Sat 12 Dec", set large on the stub. */
  day: string;
  imageUrl?: string | null;
  onPress: () => void;
  testID: string;
}

/** An event as a ticket lying on its side: its poster art with the title, a tear line, and the day on the stub. */
export function TicketRow({ eventId, title, category, line, day, imageUrl = null, onPress, testID }: TicketRowProps) {
  const window = useWindowDimensions();
  const size = fitDisplaySize(title, window.width - 2 * gutter.page - STUB - TEAR - 2 * PAD, "display-poster", 2, 62);
  const [weekday, date, month] = day.split(" ");
  return (
    <ZoomLink eventId={eventId} onPress={onPress}>
      {(open, onTouch) => (
        <TouchCard label={line ? `${title}, ${line}` : title} testID={testID} onPress={open} onTouch={onTouch} className="mx-4">
          {(touch) => (
            <View className="flex-row rounded-card" style={{ minHeight: HEIGHT, boxShadow: SHADOW }}>
              <ZoomFrom>
                <View className="flex-1 justify-end overflow-hidden rounded-l-card bg-stage-raised">
                  <PosterArt title={title} category={category} height={HEIGHT * 1.15} />
                  {imageUrl ? (
                    <Image
                      source={{ uri: imageUrl }}
                      recyclingKey={imageUrl}
                      transition={{ duration: motion.swapMs }}
                      contentFit="cover"
                      style={FILL}
                      accessible={false}
                    />
                  ) : null}
                  <View className="absolute inset-0" style={{ backgroundImage: SHADE[imageUrl ? "photo" : "art"] }} />
                  <View className="py-3.5" style={{ paddingHorizontal: PAD }}>
                    <Text
                      variant="body"
                      allowFontScaling={false}
                      className="font-display font-extrabold uppercase text-on-photo"
                      style={{ fontSize: size, lineHeight: size * displayFaces["display-poster"].lineHeightRatio }}
                    >
                      {title}
                    </Text>
                    {line ? (
                      <Text variant="meta" tabular className="mt-1.5 font-medium text-on-photo">
                        {line}
                      </Text>
                    ) : null}
                  </View>
                  <PosterRim className="rounded-l-card" />
                  <TouchLight touch={touch} />
                </View>
              </ZoomFrom>
              <Tear />
              <View className="items-center justify-center rounded-r-card bg-surface-raised" style={{ width: STUB, boxShadow: EDGE }}>
                <Text variant="label" allowFontScaling={false} className="uppercase text-on-photo">
                  {weekday}
                </Text>
                <Text
                  variant="body"
                  allowFontScaling={false}
                  className="font-display font-black text-on-photo"
                  style={displayFaceStyle("display-numeral", 36)}
                >
                  {date}
                </Text>
                <Text variant="label" allowFontScaling={false} className="uppercase text-on-photo">
                  {month}
                </Text>
              </View>
            </View>
          )}
        </TouchCard>
      )}
    </ZoomLink>
  );
}
