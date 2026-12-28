import type { ApiEventDetail } from "@turnout/contract/events";
import type { Point } from "@turnout/contract/geo";
import {
  GETTING_HOME_TITLE,
  gettingHome,
  type GettingHome as Home,
  METRO_TIMINGS_LINK,
  type NearStation,
} from "@turnout/contract/gettingHome";
import { LAST_TRAIN } from "@turnout/contract/metro";
import { sizes } from "@turnout/design-tokens";
import { Clock, HouseLine, NavigationArrow, Taxi, Train } from "phosphor-react-native";
import { use } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion } from "react-native-reanimated";
import { event as copy } from "@/copy/event";
import { LIGHT } from "@/ui/fx/light";
import { IconWell } from "@/ui/IconWell";
import { ArrivalContext, LitBadge } from "@/ui/LitBadge";
import { LitCard } from "@/ui/LitCard";
import { Button } from "@/ui/primitives/Button";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { useColors } from "@/ui/theme";
import { Section } from "./page";

const ICONS = { train: Train, end: Clock, ride: Taxi } as const;

const RAIL = 4;
const STOP = 18;

/** The metro line running past, with the station as a lit stop on it. At the end of a line the rail stops there. Decoration. */
function LineStop({ end }: { end: boolean }) {
  const colors = useColors();
  const still = useReducedMotion();
  const arrival = use(ArrivalContext);
  const drawn = useAnimatedStyle(() => ({ transform: [{ scaleY: still || !arrival ? 1 : 1 - (1 - arrival.get()) ** 3 }] }));
  return (
    <View
      className="w-10 items-center justify-center self-stretch"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View
        className="absolute bottom-0 rounded-pill"
        style={[{ width: RAIL, top: end ? "50%" : 0, backgroundColor: colors.outline, transformOrigin: "top" }, drawn]}
        testID={end ? "metro-line-end" : "metro-line-through"}
      />
      <View className="rounded-pill bg-surface" style={{ width: STOP, height: STOP, borderWidth: RAIL, borderColor: LIGHT[1] }} />
    </View>
  );
}

/** The nearest metro station as a stop on its line. */
export function StationRow({ station }: { station: NearStation }) {
  return (
    <View
      className="min-h-15 flex-row items-center gap-3"
      accessible
      accessibilityLabel={`${station.title}. ${station.distance}`}
      testID="metro-station"
    >
      <LineStop end={station.end} />
      <View className="flex-1">
        <Text variant="body" className="font-semibold">
          {station.title}
        </Text>
        <Text variant="meta" className="text-muted">
          {station.distance}
        </Text>
      </View>
    </View>
  );
}

/** The metro's own page with the first and last trains. */
export function MetroTimings({ onOpenLink }: { onOpenLink: (url: string) => void }) {
  return (
    <TextButton
      link
      title={METRO_TIMINGS_LINK}
      accessibilityLabel={copy.metroTimingsLabel}
      className="self-start px-0"
      style={{ minHeight: sizes.buttonSecondary }}
      onPress={() => onOpenLink(LAST_TRAIN.url)}
      testID="metro-timings"
    />
  );
}

function Lines({ home, onOpenLink }: { home: Home; onOpenLink: (url: string) => void }) {
  return (
    <>
      <View className="flex-row items-center gap-3">
        <LitBadge icon={HouseLine} />
        <Text variant="title" className="shrink" accessibilityRole="header">
          {GETTING_HOME_TITLE}
        </Text>
      </View>
      {home.station ? <StationRow station={home.station} /> : null}
      {home.lines.map((line) => (
        <View key={line.about} className="flex-row items-center gap-3">
          <View className="w-10 items-center">
            <IconWell icon={ICONS[line.about]} />
          </View>
          <Text variant="body" className="flex-1">
            {line.text}
          </Text>
        </View>
      ))}
      {home.station || home.lines.some((line) => line.about === "train") ? <MetroTimings onOpenLink={onOpenLink} /> : null}
    </>
  );
}

export interface GettingHomeProps {
  event: Pick<ApiEventDetail, "venue" | "starts_at" | "ends_at">;
  now: number;
  onDirections: (point: Point) => void;
  /** Opens the metro's own page in the browser tab. */
  onOpenLink: (url: string) => void;
}

/** How to get home from an evening event, and Directions for any venue with an exact point. Nothing when there is neither. */
export function GettingHome({ event, now, onDirections, onOpenLink }: GettingHomeProps) {
  const { lat, lng, name } = event.venue;
  const point = lat !== null && lng !== null ? { lat, lng } : null;
  const home = gettingHome({ point, startsAt: event.starts_at, endsAt: event.ends_at, now });
  if (!home && !point) return null;
  const directions = point ? (
    <Button
      variant="secondary"
      icon={NavigationArrow}
      title={copy.directions}
      accessibilityLabel={name ? copy.directionsLabel(name) : copy.directionsLabelFallback}
      onPress={() => onDirections(point)}
      testID="event-directions"
    />
  ) : null;
  return (
    <Section testID="getting-home">
      {home ? (
        <LitCard on={false} className="gap-3.5 p-4">
          <Lines home={home} onOpenLink={onOpenLink} />
          {directions}
        </LitCard>
      ) : (
        directions
      )}
    </Section>
  );
}
