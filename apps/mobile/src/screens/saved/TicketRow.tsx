import type { AppViewSource } from "@turnout/contract/app/stats";
import { colors, displayFaces, gutter } from "@turnout/design-tokens";
import { useWindowDimensions, View } from "react-native";
import { ZoomFrom, ZoomLink } from "@/screens/event/ZoomLink";
import { CUT, SHADOW } from "@/screens/home/EventCard";
import { type Touch, TouchCard, TouchLight } from "@/screens/home/TouchCard";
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
/** The words stand at the left, so it is darkest there. */
const SHADE = `linear-gradient(90deg, ${fade(stage, 0.66)}, ${fade(stage, 0.42)} 62%, ${fade(stage, 0)})`;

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
  /** The page it stands on, for the counts. */
  from: AppViewSource;
  title: string;
  category: string;
  /** The day, time and place, in one line. */
  line: string;
  /** Said in semibold before the line: "Called off". */
  note?: string;
  /** "Sat 12 Dec", set large on the stub. */
  day: string;
  /** Left out for an event with no page to open: the ticket then lies still. */
  onPress?: () => void;
  testID: string;
}

/** An event as a ticket lying on its side: its poster art with the title, a tear line, and the day on the stub. */
export function TicketRow({ eventId, from, title, category, line, note, day, onPress, testID }: TicketRowProps) {
  const window = useWindowDimensions();
  const size = fitDisplaySize(title, window.width - 2 * gutter.page - STUB - TEAR - 2 * PAD, "display-poster", 2, 62);
  const [weekday, date, month] = day.split(" ");
  const label = [title, note, line].filter(Boolean).join(", ");
  const ticket = (touch: Touch | null) => {
    const art = (
      <View className="flex-1 justify-end overflow-hidden rounded-l-card bg-stage-raised">
        <PosterArt title={title} category={category} height={HEIGHT * 1.15} />
        <View className="absolute inset-0" style={{ backgroundImage: SHADE }} />
        <View className="py-3.5" style={{ paddingHorizontal: PAD }}>
          <Text
            variant="body"
            allowFontScaling={false}
            className="font-display font-extrabold uppercase text-on-photo"
            style={{ fontSize: size, lineHeight: size * displayFaces["display-poster"].lineHeightRatio }}
          >
            {title}
          </Text>
          {note ? (
            <Text variant="meta" className="mt-1.5 font-semibold text-on-photo">
              {note}
            </Text>
          ) : null}
          {line ? (
            <Text variant="meta" tabular className="mt-1.5 font-medium text-on-photo">
              {line}
            </Text>
          ) : null}
        </View>
        <PosterRim className="rounded-l-card" />
        {touch ? <TouchLight touch={touch} /> : null}
      </View>
    );
    return (
      <View className="flex-row rounded-card" style={{ minHeight: HEIGHT, boxShadow: SHADOW }}>
        {touch ? <ZoomFrom>{art}</ZoomFrom> : art}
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
    );
  };
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={label} className="mx-4" testID={testID}>
        {ticket(null)}
      </View>
    );
  }
  return (
    <ZoomLink eventId={eventId} from={from} onPress={onPress}>
      {(open, onTouch) => (
        <TouchCard label={label} testID={testID} onPress={open} onTouch={onTouch} className="mx-4">
          {ticket}
        </TouchCard>
      )}
    </ZoomLink>
  );
}
