import type { ApiEvent } from "@turnout/contract/events";
import { Pressable, View } from "react-native";
import { home } from "@/copy/home";
import { areaLabel } from "@/model/eventList";
import { formatEventShort, formatEventWhen, priceFrom } from "@/model/eventTime";
import { newcomerBadges } from "@/model/tags";
import { categoryLine, Poster } from "@/ui/Poster";
import { dimOnPress } from "@/ui/primitives/press";
import { Text } from "@/ui/primitives/Text";

export interface EventCardProps {
  event: ApiEvent;
  /** How far the venue is ("2.1 km"), when Near me is on and the venue has an exact point. */
  distance?: string | null;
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

function cardLabel(event: ApiEvent, distance: string | null): string {
  return home.cardLabel({
    title: event.title,
    category: categoryLine(event.category),
    when: formatEventWhen(event.starts_at_local),
    place: placeText(event),
    distance,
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

function DistanceLine({ distance }: { distance: string | null }) {
  if (distance === null) return null;
  return (
    <Text variant="meta" tabular className="text-muted">
      {distance}
    </Text>
  );
}

/** The soonest event as a ticket: poster, a dashed tear line, then a stub with the time, the place, the host and the price. */
export function FeaturedCard({ event, distance = null, onPress }: EventCardProps) {
  const price = priceFrom(event);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={cardLabel(event, distance)}
      onPress={() => onPress(event.id)}
      testID={`event-card-${event.id}`}
      className="mx-4 overflow-hidden rounded-featured border border-line bg-surface"
      style={dimOnPress}
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Poster variant="featured" title={event.title} category={event.category} imageUrl={event.image_url} className="rounded-b-none" />
      </View>
      <View accessible={false} className="border-t border-dashed border-line" />
      <View accessible={false} className="flex-row items-center justify-between gap-3 px-4 py-3">
        <View className="min-w-0 flex-1">
          <Text variant="control" tabular>
            {formatEventShort(event.starts_at_local)}
          </Text>
          <Text variant="meta" className="text-muted" numberOfLines={2}>
            {placeText(event)}
          </Text>
          <DistanceLine distance={distance} />
          <GuideLine event={event} />
        </View>
        {price ? (
          <View className="items-end">
            {price.isRange ? (
              <Text variant="label" className="text-muted">
                {home.from}
              </Text>
            ) : null}
            <Text variant="title" tabular>
              {price.amount}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

export interface EventTileProps extends EventCardProps {
  /** Writes the date in the time line, for a list with no day headings. */
  dated?: boolean;
}

/** An event as a poster tile with its time, place, host and price under it. Two sit side by side. */
export function EventTile({ event, distance = null, dated = false, onPress }: EventTileProps) {
  const price = priceText(event);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={cardLabel(event, distance)}
      onPress={() => onPress(event.id)}
      testID={`event-card-${event.id}`}
      className="flex-1"
      style={dimOnPress}
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Poster variant="tile" title={event.title} category={event.category} imageUrl={event.image_url} />
      </View>
      <View accessible={false} className="mt-2">
        <Text variant="control" tabular className="font-semibold">
          {dated ? formatEventWhen(event.starts_at_local) : formatEventShort(event.starts_at_local)}
        </Text>
        <Text variant="meta" className="text-muted" numberOfLines={2}>
          {placeText(event)}
        </Text>
        <DistanceLine distance={distance} />
        {price ? (
          <Text variant="meta" tabular className="text-muted">
            {price}
          </Text>
        ) : null}
        <GuideLine event={event} />
      </View>
    </Pressable>
  );
}

export interface EventTileRowProps extends Omit<EventTileProps, "event" | "distance"> {
  events: readonly [ApiEvent] | readonly [ApiEvent, ApiEvent];
  distance?: (event: ApiEvent) => string | null;
}

/** A row of a list: two tiles side by side, or one with the space of the other beside it. */
export function EventTileRow({ events: [first, second], distance, dated, onPress }: EventTileRowProps) {
  return (
    <View className="flex-row gap-3 px-4 pb-4">
      <EventTile event={first} distance={distance?.(first)} dated={dated} onPress={onPress} />
      {second ? <EventTile event={second} distance={distance?.(second)} dated={dated} onPress={onPress} /> : <View className="flex-1" />}
    </View>
  );
}
