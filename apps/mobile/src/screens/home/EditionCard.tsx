import { colors } from "@turnout/design-tokens";
import { View } from "react-native";
import { picks } from "@/copy/picks";
import type { EditionCardFacts } from "@/model/editions";
import { formatEventDay } from "@/model/eventTime";
import { fade, LIGHT } from "@/ui/fx/light";
import { Mark } from "@/ui/fx/Mark";
import { EDGE } from "@/ui/IconWell";
import { Text } from "@/ui/primitives/Text";
import { displayFaceStyle } from "@/ui/textScale";
import { SHADOW } from "./EventCard";
import { TouchCard, TouchLight } from "./TouchCard";

const [, mid] = LIGHT;
/** The hairline frame stands this far inside the edge. */
const FRAME = 6;
const MARK = 44;

/** The way into an edition of picks: a printed slip with a frame and the mark as its signature. No poster and no bites, so it reads as no event. */
export function EditionCard({ edition, onPress }: { edition: EditionCardFacts; onPress: (slug: string) => void }) {
  const dates = picks.dates(formatEventDay(edition.first_day), formatEventDay(edition.last_day));
  return (
    <TouchCard
      label={picks.cardLabel(edition.title, dates)}
      testID={`edition-${edition.slug}`}
      onPress={() => onPress(edition.slug)}
      className="mx-4"
    >
      {(touch) => (
        <View className="rounded-card" style={{ boxShadow: SHADOW }}>
          <View
            className="flex-row items-center gap-3 overflow-hidden rounded-card bg-surface-raised px-5 py-4"
            style={{
              backgroundImage: `radial-gradient(circle 150px at 100% 100%, ${fade(mid, 0.3)}, ${fade(mid, 0)})`,
              boxShadow: EDGE,
            }}
          >
            <View className="absolute rounded-control border border-line" style={{ inset: FRAME }} />
            <View className="min-w-0 flex-1">
              <Text
                variant="display"
                allowFontScaling={false}
                className="font-display font-black uppercase text-on-photo"
                style={displayFaceStyle("display-poster", 30)}
              >
                {edition.title}
              </Text>
              <Text variant="meta" tabular className="mt-1 text-muted">
                {`${dates}. ${picks.byHand}`}
              </Text>
            </View>
            <View style={{ transform: [{ rotate: "-9deg" }] }}>
              <Mark size={MARK} color={colors.dark.lightHot} />
            </View>
            <TouchLight touch={touch} />
          </View>
        </View>
      )}
    </TouchCard>
  );
}
