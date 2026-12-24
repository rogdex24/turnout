import type { ApiEvent } from "@turnout/contract/events";
import { colors } from "@turnout/design-tokens";
import { View } from "react-native";
import { home } from "@/copy/home";
import { areaLabel } from "@/model/eventList";
import { formatEventShort, formatEventWhen, priceFrom } from "@/model/eventTime";
import { newcomerBadges } from "@/model/tags";
import { ZoomFrom, ZoomLink } from "@/screens/event/ZoomLink";
import { fade } from "@/ui/fx/light";
import { PAGE_REST } from "@/ui/fx/useLoopClock";
import { useTilt } from "@/ui/fx/useTilt";
import { categoryLine, Poster } from "@/ui/Poster";
import { Text } from "@/ui/primitives/Text";
import { displayFaceStyle } from "@/ui/textScale";
import { TouchCard, TouchLight } from "./TouchCard";

export interface EventCardProps {
  event: ApiEvent;
  onPress: (eventId: string) => void;
}

/** The place line: the venue and the area, or the area alone when the source gave no venue name. */
function placeText(event: ApiEvent): string {
  const area = areaLabel(event.venue.area);
  return event.venue.name ? `${event.venue.name}, ${area}` : area;
}

function priceText(event: ApiEvent): string | null {
  const price = priceFrom(event);
  if (!price) return null;
  return price.isRange ? `${home.from} ${price.amount}` : price.amount;
}

function cardLabel(event: ApiEvent): string {
  return home.cardLabel({
    title: event.title,
    category: categoryLine(event.category),
    when: formatEventWhen(event.starts_at_local),
    place: placeText(event),
    host: event.organiser?.name ?? null,
    badges: newcomerBadges(event.tags).map((tag) => tag.label),
    price: priceText(event),
  });
}

/** The host's name and the newcomer badges (Solo-friendly, Beginner-friendly), when the event has them. */
function GuideLine({ event }: { event: ApiEvent }) {
  const badges = newcomerBadges(event.tags);
  if (!event.organiser && badges.length === 0) return null;
  return (
    <View className="mt-1 gap-1">
      {event.organiser ? (
        <Text variant="meta" className="text-muted" numberOfLines={1} testID={`event-card-host-${event.id}`}>
          {home.host(event.organiser.name)}
        </Text>
      ) : null}
      {badges.length > 0 ? (
        <View className="flex-row flex-wrap gap-1.5">
          {badges.map((badge) => (
            <View key={badge.id} className="rounded-pill bg-surface-raised px-2 py-0.5">
              <Text variant="label">{badge.label}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const { stage, stageRaised, onPhoto } = colors.dark;
export const SHADOW = `0 14px 32px ${fade(stage, 0.7)}`;
/** The hairline along a cut. */
export const CUT = fade(onPhoto, 0.16);
/** The bite at each end of the tear line. */
const NOTCH = 11;

/**
 * The strip the ticket tears along. Its two ends are cut round, so the page and its light show through them, and a hairline runs
 * along the cut.
 */
export function Tear() {
  const cut = (at: string) =>
    `radial-gradient(circle ${NOTCH * 3}px at ${at} 50%, ${fade(stage, 0)} ${NOTCH - 1.2}px, ${CUT} ${NOTCH - 0.4}px, ${CUT} ${NOTCH + 0.4}px, ${stageRaised} ${NOTCH + 1.2}px)`;
  const end = { width: NOTCH + 2, height: NOTCH * 2 };
  return (
    <View className="flex-row">
      <View style={[end, { backgroundImage: cut("0%") }]} />
      <View className="flex-1 flex-row items-center justify-between overflow-hidden bg-surface-raised">
        {DASHES.map((dash) => (
          <View key={dash} className="rounded-pill" style={{ width: 5, height: 1.5, backgroundColor: fade(onPhoto, 0.24) }} />
        ))}
      </View>
      <View style={[end, { backgroundImage: cut("100%") }]} />
    </View>
  );
}
const DASHES = Array.from({ length: 30 }, (_, i) => i);

export interface FeaturedCardProps extends EventCardProps {
  /** On screen and in front: the ticket leans a little with the phone. */
  live?: boolean;
}

/** The soonest event as a ticket: the poster, a tear line with a bite at each end, then a stub with the time, the place, the host and the price. */
export function FeaturedCard({ event, onPress, live = false }: FeaturedCardProps) {
  const price = priceFrom(event);
  const tilt = useTilt(live, PAGE_REST);
  return (
    <ZoomLink eventId={event.id} onPress={() => onPress(event.id)}>
      {(open, onTouch) => (
        <TouchCard label={cardLabel(event)} testID={`event-card-${event.id}`} onPress={open} onTouch={onTouch} className="mx-4" tilt={tilt}>
          {(touch) => (
            <View className="rounded-featured" style={{ boxShadow: SHADOW }}>
              <ZoomFrom>
                <View
                  className="overflow-hidden rounded-t-featured"
                  importantForAccessibility="no-hide-descendants"
                  accessibilityElementsHidden
                >
                  <Poster
                    variant="featured"
                    title={event.title}
                    category={event.category}
                    imageUrl={event.image_url}
                    className="rounded-b-none"
                  />
                  <TouchLight touch={touch} />
                </View>
              </ZoomFrom>
              <Tear />
              <View className="flex-row items-center justify-between gap-3 rounded-b-featured bg-surface-raised px-4 pb-4 pt-0.5">
                <View className="min-w-0 flex-1">
                  <Text variant="control" tabular className="font-semibold">
                    {formatEventShort(event.starts_at_local)}
                  </Text>
                  <Text variant="meta" className="text-muted" numberOfLines={2}>
                    {placeText(event)}
                  </Text>
                  <GuideLine event={event} />
                </View>
                {price ? (
                  <View className="items-end">
                    {price.isRange ? (
                      <Text variant="label" className="text-muted">
                        {home.from}
                      </Text>
                    ) : null}
                    <Text
                      variant="body"
                      tabular
                      allowFontScaling={false}
                      className="font-display font-extrabold text-on-photo"
                      style={displayFaceStyle("display-numeral", 30)}
                    >
                      {price.amount}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          )}
        </TouchCard>
      )}
    </ZoomLink>
  );
}

/** An event as a poster tile with its time, place, host and price under it. Two sit side by side. */
export function EventTile({ event, onPress }: EventCardProps) {
  const price = priceText(event);
  return (
    <ZoomLink eventId={event.id} onPress={() => onPress(event.id)}>
      {(open, onTouch) => (
        <TouchCard label={cardLabel(event)} testID={`event-card-${event.id}`} onPress={open} onTouch={onTouch} className="flex-1">
          {(touch) => (
            <>
              <View className="rounded-card" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <ZoomFrom>
                  <View className="overflow-hidden rounded-card">
                    <Poster variant="tile" title={event.title} category={event.category} imageUrl={event.image_url} />
                    <TouchLight touch={touch} />
                  </View>
                </ZoomFrom>
              </View>
              <View accessible={false} className="mt-2.5">
                <Text variant="control" tabular className="font-semibold">
                  {formatEventShort(event.starts_at_local)}
                </Text>
                <Text variant="meta" className="text-muted" numberOfLines={2}>
                  {placeText(event)}
                </Text>
                {price ? (
                  <Text variant="meta" tabular className="font-medium">
                    {price}
                  </Text>
                ) : null}
                <GuideLine event={event} />
              </View>
            </>
          )}
        </TouchCard>
      )}
    </ZoomLink>
  );
}
