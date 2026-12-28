import { colors } from "@turnout/design-tokens";
import type { ReactNode } from "react";
import { View } from "react-native";
import { picks } from "@/copy/picks";
import type { EditionCardFacts } from "@/model/editions";
import { formatEventDay } from "@/model/eventTime";
import { Mark } from "@/ui/fx/Mark";
import { EDGE } from "@/ui/IconWell";
import { Text } from "@/ui/primitives/Text";
import { displayFaceStyle } from "@/ui/textScale";
import { SHADOW } from "./EventCard";
import { TouchCard, TouchLight } from "./TouchCard";

/** The hairline frame stands this far inside the edge. */
const FRAME = 6;
/** The size of what signs a slip. */
export const MARK = 44;

export interface SlipProps {
  title: string;
  line: string;
  /** What a screen reader hears for the whole card. */
  label: string;
  /** What stands at the right, where a signature goes. */
  sign: ReactNode;
  onPress: () => void;
  testID: string;
}

/** A printed slip with a frame, for a card on Home that is no event: no poster and no bites. */
export function Slip({ title, line, label, sign, onPress, testID }: SlipProps) {
  return (
    <TouchCard label={label} testID={testID} onPress={onPress} className="mx-4">
      {(touch) => (
        <View className="rounded-card" style={{ boxShadow: SHADOW }}>
          <View
            className="flex-row items-center gap-3 overflow-hidden rounded-card bg-surface-raised px-5 py-4"
            style={{ boxShadow: EDGE }}
          >
            <View className="absolute rounded-control border border-line" style={{ inset: FRAME }} />
            <View className="min-w-0 flex-1">
              <Text
                variant="display"
                allowFontScaling={false}
                className="font-display font-black uppercase text-on-photo"
                style={displayFaceStyle("display-poster", 30)}
              >
                {title}
              </Text>
              <Text variant="meta" tabular className="mt-1 text-muted">
                {line}
              </Text>
            </View>
            {sign}
            <TouchLight touch={touch} />
          </View>
        </View>
      )}
    </TouchCard>
  );
}

/** The way into an edition of picks, with the mark as its signature. */
export function EditionCard({ edition, onPress }: { edition: EditionCardFacts; onPress: (slug: string) => void }) {
  const dates = picks.dates(formatEventDay(edition.first_day), formatEventDay(edition.last_day));
  return (
    <Slip
      title={edition.title}
      line={`${dates}. ${picks.byHand}`}
      label={picks.cardLabel(edition.title, dates)}
      sign={
        <View style={{ transform: [{ rotate: "-9deg" }] }}>
          <Mark size={MARK} color={colors.dark.lightHot} />
        </View>
      }
      onPress={() => onPress(edition.slug)}
      testID={`edition-${edition.slug}`}
    />
  );
}
