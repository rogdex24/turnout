import type { ApiEventDetail } from "@turnout/contract/events";
import { colors, springs } from "@turnout/design-tokens";
import { ArrowSquareOut, BookmarkSimple } from "phosphor-react-native";
import { type ComponentRef, type ReactNode, useRef } from "react";
import { View } from "react-native";
import Animated, {
  type SharedValue,
  SlideInDown,
  SlideOutDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { event as copy } from "@/copy/event";
import { home } from "@/copy/home";
import { areaLabel } from "@/model/eventList";
import { priceFrom } from "@/model/eventTime";
import { safeWebUrl } from "@/model/externalLink";
import { SHADOW, Tear } from "@/screens/home/EventCard";
import { fade, LIGHT } from "@/ui/fx/light";
import { EDGE } from "@/ui/IconWell";
import { LitToggle } from "@/ui/LitToggle";
import { Button } from "@/ui/primitives/Button";
import { Text } from "@/ui/primitives/Text";
import { displayFaceStyle } from "@/ui/textScale";
import { Section, usePlace } from "./page";

const { stage } = colors.dark;

function Facts({ event, alone }: { event: ApiEventDetail; alone: boolean }) {
  const price = priceFrom(event);
  const area = areaLabel(event.venue.area);
  return (
    <View
      className={`flex-row items-center justify-between gap-3 rounded-t-featured bg-surface-raised px-4 pb-3 pt-4 ${alone ? "rounded-b-featured" : ""}`}
      style={{ boxShadow: EDGE }}
    >
      <View className="min-w-0 flex-1">
        <Text variant="title" numberOfLines={2}>
          {event.venue.name ?? area ?? home.city}
        </Text>
        {event.venue.name && area ? (
          <Text variant="meta" className="text-muted">
            {area}
          </Text>
        ) : null}
      </View>
      {price ? (
        <View className="items-end" accessible accessibilityLabel={price.isRange ? `${copy.from} ${price.amount}` : price.amount}>
          {price.isRange ? (
            <Text variant="label" className="text-muted">
              {copy.from}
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
  );
}

export interface BookButtonProps {
  /** The web address of the booking page. */
  url: string;
  source: string | null;
  clock: SharedValue<number>;
  onBook: (url: string) => void;
  testID: string;
}

/** Book, over a low light that breathes and flares while the button is held down. */
export function BookButton({ url, source, clock, onBook, testID }: BookButtonProps) {
  const held = useSharedValue(0);
  const [hot, mid] = LIGHT;
  const light = useAnimatedStyle(() => {
    const breath = 0.5 + 0.5 * Math.sin(clock.get() * 1.9);
    const down = held.get();
    return {
      opacity: 0.3 + 0.1 * breath + 0.6 * down,
      transform: [{ scaleX: 1 + 0.03 * breath + 0.05 * down }, { scaleY: 1 + 0.12 * breath + 0.5 * down }],
    };
  });
  return (
    <View>
      <Animated.View
        className="absolute"
        pointerEvents="none"
        style={[
          {
            top: 4,
            bottom: -20,
            left: -12,
            right: -12,
            backgroundImage: `radial-gradient(ellipse closest-side, ${hot}, ${fade(mid, 0.8)} 46%, ${fade(mid, 0)})`,
          },
          light,
        ]}
      />
      <Button
        title={source ? copy.book(source) : copy.bookFallback}
        accessibilityLabel={source ? copy.bookLabel(source) : copy.bookLabelFallback}
        icon={ArrowSquareOut}
        sheen
        onPressIn={() => held.set(withTiming(1, { duration: 90 }))}
        onPressOut={() => held.set(withSpring(0, springs.gentle))}
        onPress={() => onBook(url)}
        testID={testID}
      />
    </View>
  );
}

export interface TicketStubProps {
  event: ApiEventDetail;
  clock: SharedValue<number>;
  /** The foot of the Book button, from the top of the page. The page docks a second one once it is out of view. */
  bookFoot: SharedValue<number | null>;
  saved: boolean;
  started: boolean;
  bookingAnswer?: ReactNode;
  /** In Book's place for an event with no booking page. */
  rsvpAction?: ReactNode;
  onBook: (url: string) => void;
  onToggleSave: () => void;
}

/** The ticket stub: venue and price over a tear line, then Book (opens the browser tab) or "I'm coming", and Save until the event starts. */
export function TicketStub({ event, clock, bookFoot, saved, started, bookingAnswer, rsvpAction, onBook, onToggleSave }: TicketStubProps) {
  const book = useRef<ComponentRef<typeof View>>(null);
  const onBookLayout = usePlace(book, (_top, foot) => bookFoot.set(foot));
  const ticketUrl = safeWebUrl(event.ticket_url);
  return (
    <Section testID="event-ticket">
      <View accessible={false} className="rounded-featured" style={{ boxShadow: SHADOW }}>
        <Facts event={event} alone={started} />
        {started ? null : (
          <>
            <Tear />
            <View className="gap-3.5 rounded-b-featured bg-surface-raised px-3.5 pb-3.5 pt-2">
              {rsvpAction ?? (
                <>
                  {bookingAnswer}
                  {ticketUrl ? (
                    <View ref={book} onLayout={onBookLayout} testID="event-book-place">
                      <BookButton url={ticketUrl} source={event.source.name} clock={clock} onBook={onBook} testID="event-book" />
                    </View>
                  ) : null}
                </>
              )}
              <LitToggle on={saved}>
                <Button
                  variant="secondary"
                  title={saved ? copy.saved : copy.save}
                  accessibilityLabel={saved ? copy.savedLabel : copy.saveLabel}
                  accessibilityState={{ selected: saved }}
                  icon={BookmarkSimple}
                  iconWeight={saved ? "fill" : "regular"}
                  on={saved}
                  onPress={onToggleSave}
                  testID="event-save"
                />
              </LitToggle>
            </View>
          </>
        )}
      </View>
    </Section>
  );
}

/** The room the docked Book takes at the foot of the page, over the home indicator. */
export const DOCK = 84;

/** Book again at the foot of the page while the ticket's own is out of view. */
export function BookDock(props: Omit<BookButtonProps, "testID">) {
  const { bottom } = useSafeAreaInsets();
  return (
    <Animated.View
      className="absolute inset-x-0 bottom-0 px-4 pt-7"
      pointerEvents="box-none"
      style={{
        paddingBottom: Math.max(bottom, 12),
        backgroundImage: `linear-gradient(180deg, ${fade(stage, 0)}, ${fade(stage, 0.92)} 30%)`,
      }}
      entering={SlideInDown.springify().damping(17).stiffness(150)}
      exiting={SlideOutDown.duration(180)}
    >
      <BookButton {...props} testID="event-book-dock" />
    </Animated.View>
  );
}
