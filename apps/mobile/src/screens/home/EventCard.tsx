import type { AppViewSource } from "@turnout/contract/app/stats";
import type { ApiEvent } from "@turnout/contract/events";
import { colors } from "@turnout/design-tokens";
import { CaretDown } from "phosphor-react-native";
import { View } from "react-native";
import { home } from "@/copy/home";
import { areaLabel } from "@/model/eventList";
import { formatEventShort, formatEventWhen, type PriceHeadline, priceFrom } from "@/model/eventTime";
import { newcomerBadges } from "@/model/tags";
import { ZoomFrom, ZoomLink } from "@/screens/event/ZoomLink";
import { fade } from "@/ui/fx/light";
import { PAGE_REST } from "@/ui/fx/useLoopClock";
import { useTilt } from "@/ui/fx/useTilt";
import { categoryLine, Poster, usePhoto } from "@/ui/Poster";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { displayFaceStyle } from "@/ui/textScale";
import { TouchCard, TouchLight } from "./TouchCard";

export interface EventCardProps {
  event: ApiEvent;
  /** How far the venue is ("2.1 km"), when Near me is on and the venue has an exact point. */
  distance?: string | null;
  /** The list the card stands in, for the counts. */
  from?: AppViewSource;
  /** Told as the card is pressed, before the page opens. */
  onOpened?: (eventId: string) => void;
  onPress: (eventId: string) => void;
}

/** The place line: the venue and the area, whichever of the two the source gave. */
function placeText({ venue }: ApiEvent): string {
  return [venue.name, areaLabel(venue.area)].filter(Boolean).join(", ") || home.city;
}

const priceLine = (price: PriceHeadline) => (price.isRange ? `${home.from} ${price.amount}` : price.amount);

function priceText(event: ApiEvent): string | null {
  const price = priceFrom(event);
  return price && priceLine(price);
}

/** The price on a ticket's stub: large figures, or plain words when no amount holds for everyone. `spoken`: it stands alone, not in a card with its own label. */
export function PriceFigure({ price, spoken = false }: { price: PriceHeadline; spoken?: boolean }) {
  if (price.words) {
    return (
      <Text variant="control" className="text-right font-semibold text-on-photo" style={{ maxWidth: "45%" }}>
        {price.amount}
      </Text>
    );
  }
  return (
    <View className="items-end" accessible={spoken} accessibilityLabel={spoken ? priceLine(price) : undefined}>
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
  );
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

function DistanceLine({ distance }: { distance: string | null }) {
  if (distance === null) return null;
  return (
    <Text variant="meta" tabular className="text-muted">
      {distance}
    </Text>
  );
}

/** The title as text, for a card with a photo: nothing is printed on the picture. */
function PhotoTitle({ title }: { title: string }) {
  return (
    <Text variant="control" className="mb-0.5 font-semibold text-on-photo" numberOfLines={2}>
      {title}
    </Text>
  );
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
  /** Writes the date in the time line, for a list with no day headings. */
  dated?: boolean;
  /** On screen and in front: the ticket leans a little with the phone. */
  live?: boolean;
}

/** The soonest event as a ticket: the poster, a tear line with a bite at each end, then a stub with the time, the place, the host and the price. */
export function FeaturedCard({ event, distance = null, dated = false, from = "home", onOpened, onPress, live = false }: FeaturedCardProps) {
  const { photo, onPhotoError } = usePhoto(event.image_url);
  const price = priceFrom(event);
  const tilt = useTilt(live, PAGE_REST);
  return (
    <ZoomLink eventId={event.id} from={from} onOpened={() => onOpened?.(event.id)} onPress={() => onPress(event.id)}>
      {(open, onTouch) => (
        <TouchCard
          label={cardLabel(event, distance)}
          testID={`event-card-${event.id}`}
          onPress={open}
          onTouch={onTouch}
          className="mx-4"
          tilt={tilt}
        >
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
                    imageUrl={photo}
                    onPhotoError={onPhotoError}
                    className="rounded-b-none"
                  />
                  <TouchLight touch={touch} />
                </View>
              </ZoomFrom>
              <Tear />
              <View className="flex-row items-center justify-between gap-3 rounded-b-featured bg-surface-raised px-4 pb-4 pt-0.5">
                <View className="min-w-0 flex-1">
                  {photo ? <PhotoTitle title={event.title} /> : null}
                  <Text variant="control" tabular className={photo ? undefined : "font-semibold"}>
                    {dated ? formatEventWhen(event.starts_at_local) : formatEventShort(event.starts_at_local)}
                  </Text>
                  <Text variant="meta" className="text-muted" numberOfLines={2}>
                    {placeText(event)}
                  </Text>
                  <DistanceLine distance={distance} />
                  <GuideLine event={event} />
                </View>
                {price ? <PriceFigure price={price} /> : null}
              </View>
            </View>
          )}
        </TouchCard>
      )}
    </ZoomLink>
  );
}

export interface EventTileProps extends EventCardProps {
  /** Writes the date in the time line, for a list with no day headings. */
  dated?: boolean;
}

/** An event as a poster tile with its time, place, host and price under it. Two sit side by side. */
export function EventTile({ event, distance = null, dated = false, from = "home", onOpened, onPress }: EventTileProps) {
  const { photo, onPhotoError } = usePhoto(event.image_url);
  const price = priceText(event);
  return (
    <ZoomLink eventId={event.id} from={from} onOpened={() => onOpened?.(event.id)} onPress={() => onPress(event.id)}>
      {(open, onTouch) => (
        <TouchCard label={cardLabel(event, distance)} testID={`event-card-${event.id}`} onPress={open} onTouch={onTouch} className="flex-1">
          {(touch) => (
            <>
              <View className="rounded-card" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
                <ZoomFrom>
                  <View className="overflow-hidden rounded-card">
                    <Poster variant="tile" title={event.title} category={event.category} imageUrl={photo} onPhotoError={onPhotoError} />
                    <TouchLight touch={touch} />
                  </View>
                </ZoomFrom>
              </View>
              <View accessible={false} className="mt-2.5">
                {photo ? <PhotoTitle title={event.title} /> : null}
                <Text variant="control" tabular className={photo ? undefined : "font-semibold"}>
                  {dated ? formatEventWhen(event.starts_at_local) : formatEventShort(event.starts_at_local)}
                </Text>
                <Text variant="meta" className="text-muted" numberOfLines={2}>
                  {placeText(event)}
                </Text>
                <DistanceLine distance={distance} />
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

/** "3 more here at the same time", under the card they stand behind. Pressed, they come out as cards of their own. */
export function MoreHere({ count, onPress, testID }: { count: number; onPress: () => void; testID: string }) {
  return (
    <TextButton title={home.card.more(count)} icon={CaretDown} onPress={onPress} className="self-start px-0 text-left" testID={testID} />
  );
}

export interface EventTileRowProps extends Omit<EventTileProps, "event" | "distance"> {
  events: readonly [ApiEvent] | readonly [ApiEvent, ApiEvent];
  distance?: (event: ApiEvent) => string | null;
  /** How many events stand behind a tile (`folded`), and what brings them out. */
  hidden?: ReadonlyMap<string, number>;
  onUnfold?: (eventId: string) => void;
}

/** A row of a list: two tiles side by side, or one across the page. */
export function EventTileRow({ events, distance, hidden, onUnfold, ...tile }: EventTileRowProps) {
  return (
    <View className="flex-row gap-3 px-4 pb-4">
      {events.map((event) => {
        const more = hidden?.get(event.id) ?? 0;
        return (
          <View key={event.id} className="flex-1">
            <EventTile event={event} distance={distance?.(event)} {...tile} />
            {more > 0 ? <MoreHere count={more} onPress={() => onUnfold?.(event.id)} testID={`more-${event.id}`} /> : null}
          </View>
        );
      })}
    </View>
  );
}
