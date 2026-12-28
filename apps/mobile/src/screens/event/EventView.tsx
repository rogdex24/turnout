import type { EventChange } from "@turnout/contract/app/activity";
import type { ApiEvent, ApiEventDetail, EventNewcomer } from "@turnout/contract/events";
import { HOST_APP_NAMES, hostApp } from "@turnout/contract/hostLink";
import { useIsFocused } from "expo-router";
import {
  ArrowsClockwise,
  Backpack,
  CalendarX,
  CaretLeft,
  CaretRight,
  Compass,
  ForkKnife,
  HandWaving,
  MapPin,
  Repeat,
  Stairs,
  Translate,
  Users,
  UsersThree,
  Wine,
} from "phosphor-react-native";
import { type ComponentRef, type ReactNode, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedReaction, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { common } from "@/copy/common";
import { event as copy } from "@/copy/event";
import { formatEventWhen } from "@/model/eventTime";
import { safeWebUrl } from "@/model/externalLink";
import { istDay, istWhen } from "@/model/planTime";
import { tagLabels } from "@/model/tags";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { Ripple } from "@/ui/fx/Ripple";
import { PAGE_REST, useLoopClock } from "@/ui/fx/useLoopClock";
import { EDGE, IconWell } from "@/ui/IconWell";
import { LitBadge } from "@/ui/LitBadge";
import { LitCard } from "@/ui/LitCard";
import { FadeIn, Waiting } from "@/ui/motion";
import { Icon } from "@/ui/primitives/Icon";
import { IconButton } from "@/ui/primitives/IconButton";
import { Note } from "@/ui/primitives/Note";
import { Press } from "@/ui/primitives/press";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { Hero, Marquee, PageLight, TopBar, usePageScroll } from "./EventHero";
import { EventPageContext, Section, usePlace } from "./page";
import { BookDock, DOCK, dockFoot, TicketStub } from "./TicketStub";
import { ZoomInto } from "./ZoomLink";

type EventPending = { status: "loading" } | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean };

export type EventReadState = EventPending | { status: "not_found" } | { status: "ready"; event: ApiEventDetail };

/** `listed`: the phone has the event from a list, so the top of the page is drawn while the rest is read. */
export type EventDetailState = EventReadState | { status: "listed"; event: ApiEvent; read: EventPending };

export interface EventViewProps {
  detail: EventDetailState;
  onBack: () => void;
  onRetry: () => void;
  onSeeEvents: () => void;
  /** Opens a web address in the browser tab over the app: the listing. */
  onOpenLink: (url: string) => void;
  /** Opens the booking page in the browser tab. Kept apart from `onOpenLink` so the screen can count the tap. */
  onBook: (url: string) => void;
  onOpenHost: (hostId: string) => void;
  /** The event is in Saved. */
  saved: boolean;
  onToggleSave: () => void;
  /** The event has begun: Book and Save are left out, the review action stays. */
  started: boolean;
  /** It is the day of the event, and it is not over: how to find the host goes to the top. */
  today?: boolean;
  /** What moved since the person heard of the event, or null. */
  change?: EventChange | null;
  /** The event falls in a holiday break: that it may be off, and where to check. */
  holiday?: string | null;
  /** "Checked today": when the source last printed the event, or null. */
  checked?: string | null;
  /** "Did you book?", above the Book button in the ticket stub. Owned by the screen, like the review action. */
  bookingAnswer?: ReactNode;
  /** They told us they booked, or that is still being read: a Book further down the page is not docked. */
  booked?: boolean;
  /** "I'm coming" and the way to the host, in Book's place for an event with no booking page. Owned by the screen. */
  rsvpAction?: ReactNode;
  /** "When will you leave?", right under the ticket stub, for someone with a plan to go. Owned by the screen, which has the clock. */
  leaveTime?: ReactNode;
  /** Getting home and Directions, under the ticket stub. Owned by the screen, which has the clock. */
  gettingHome?: ReactNode;
  /** "I'm going alone" and the public count. Owned by the screen, like the review action. */
  goingAloneAction?: ReactNode;
  /** "I went" and the way to the review form. Owned by the screen, so the view stays data in, taps out. */
  reviewAction?: ReactNode;
  /** The rollup and the first few reviews. Nothing when the reviews did not load. */
  reviews?: ReactNode;
  /** The follow toggle under the repeats line, for an event in a series. */
  seriesFollow?: ReactNode;
  /** Share, on the poster opposite Back. */
  shareAction?: ReactNode;
  /** False while the page is mounted out of sight, beside a reel: its light stands still. */
  active?: boolean;
}

function TagChips({ tags }: { tags: readonly string[] }) {
  const labels = tagLabels(tags);
  if (labels.length === 0) return null;
  return (
    <Section>
      <View
        className="flex-row flex-wrap gap-2"
        accessible
        accessibilityLabel={`${copy.tagsLabel}: ${labels.map((t) => t.label).join(", ")}`}
        testID="event-tags"
      >
        {labels.map((tag) => (
          <View key={tag.id} className="rounded-pill bg-surface-raised px-3 py-1.5">
            <Text variant="label">{tag.label}</Text>
          </View>
        ))}
      </View>
    </Section>
  );
}

/** The day of the event: the host's own line on how to find them, lit, because the person may be standing at the door. */
function FindThem({ line }: { line: string }) {
  return (
    <Section testID="event-find-them">
      <LitCard on className="flex-row items-center gap-3 p-4">
        <LitBadge icon={MapPin} />
        <View className="flex-1 gap-0.5">
          <Text variant="label" className="text-muted" accessibilityRole="header">
            {copy.goingAlone.findThem}
          </Text>
          <Text variant="title">{line}</Text>
        </View>
      </LitCard>
    </Section>
  );
}

/** The newcomer details, one line each. Nothing at all when the host has written none. `findUs` is null when it stands elsewhere. */
function GoingAlone({ newcomer, findUs }: { newcomer: EventNewcomer; findUs: string | null }) {
  const g = copy.goingAlone;
  const lines = [
    findUs ? { key: "find", icon: MapPin, label: g.findThem, value: findUs } : null,
    newcomer.food ? { key: "food", icon: ForkKnife, label: g.food, value: g.foods[newcomer.food] } : null,
    newcomer.alcohol ? { key: "alcohol", icon: Wine, label: g.drinks, value: g.alcohols[newcomer.alcohol] } : null,
    newcomer.taking_part ? { key: "part", icon: HandWaving, label: g.takingPart, value: g.takingParts[newcomer.taking_part] } : null,
    newcomer.skill_level ? { key: "skill", icon: Stairs, label: g.skill, value: g.skillLevel[newcomer.skill_level] } : null,
    newcomer.what_to_bring ? { key: "bring", icon: Backpack, label: g.bring, value: newcomer.what_to_bring } : null,
    newcomer.typical_size ? { key: "size", icon: Users, label: g.size, value: g.typicalSize[newcomer.typical_size] } : null,
    newcomer.languages.length > 0 ? { key: "languages", icon: Translate, label: g.languages, value: newcomer.languages.join(", ") } : null,
  ].filter((line) => line !== null);
  if (newcomer.note === null && lines.length === 0) return null;
  return (
    <Section testID="event-going-alone">
      <LitCard on={false} className="gap-3.5 p-4">
        <View className="flex-row items-center gap-3">
          <LitBadge icon={UsersThree} />
          <Text variant="title" className="shrink" accessibilityRole="header">
            {g.title}
          </Text>
        </View>
        {newcomer.note ? <Text variant="body">{newcomer.note}</Text> : null}
        {lines.map((line) => (
          <View key={line.key} className="flex-row items-center gap-3" accessible accessibilityLabel={`${line.label}: ${line.value}`}>
            <IconWell icon={line.icon} />
            <View className="flex-1">
              <Text variant="label" className="text-muted">
                {line.label}
              </Text>
              <Text variant="body">{line.value}</Text>
            </View>
          </View>
        ))}
      </LitCard>
    </Section>
  );
}

function Credit({ event, onOpenLink }: { event: ApiEventDetail; onOpenLink: (url: string) => void }) {
  const sourceUrl = safeWebUrl(event.source.url);
  const app = hostApp(sourceUrl);
  const name = app ? HOST_APP_NAMES[app] : event.source.name;
  if (!name) return null;
  const photo = Boolean(event.image_url);
  if (!sourceUrl) {
    return (
      <Section>
        <Text variant="meta" className="mt-1 text-muted" testID="event-credit">
          {copy.credit(name, photo)}
        </Text>
      </Section>
    );
  }
  return (
    <Section className="mt-0.5 flex-row items-center gap-1" testID="event-credit">
      <Text variant="meta" className="text-muted">
        {app ? copy.hostCreditPrefix : copy.creditPrefix(photo)}
      </Text>
      <Press
        effect="dim"
        accessibilityRole="link"
        accessibilityLabel={app ? copy.hostCreditLabel(name) : copy.creditLabel(name, photo)}
        onPress={() => onOpenLink(sourceUrl)}
        className="min-h-11 justify-center"
        testID="event-source"
      >
        <Text variant="meta" className="underline">
          {name}
        </Text>
      </Press>
    </Section>
  );
}

/** Who hosts it, on its own raised line: the initial, the name, and a caret because it opens the host's page. */
function HostRow({ name, onPress }: { name: string; onPress: () => void }) {
  return (
    <Press
      effect="dim"
      accessibilityRole="button"
      accessibilityLabel={copy.hostLabel(name)}
      onPress={onPress}
      className="mx-4 mt-4 flex-row items-center gap-3 rounded-card bg-surface px-3 py-2.5"
      style={{ boxShadow: EDGE }}
      testID="event-host"
    >
      {/* A character, not a code unit: a name can start with an emoji. */}
      <LitBadge letter={[...name.trim()][0] ?? ""} />
      <Text variant="control" className="flex-1 font-semibold">
        {copy.host(name)}
      </Text>
      <Icon icon={CaretRight} size="sm" tone="muted" />
    </Press>
  );
}

/**
 * Poster, date band and host, then the rest of the page. Book, Save and all below them come with the detail and never from the list's
 * copy: a line that arrived late above them would move a button under the finger.
 *
 * `first` is what the page opened with. A top that came later fades in, and never the buttons on the poster: glass does not draw inside
 * a fade. The sections of the rest arrive by themselves (`Section`).
 */
function EventPage({
  detail,
  first,
  active = true,
  ...props
}: EventViewProps & { detail: Extract<EventDetailState, { event: ApiEvent }>; first: EventDetailState["status"] }) {
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const { event } = detail;
  const Top = first === "ready" || first === "listed" ? View : FadeIn;
  const host = event.organiser;

  const { scroll, ended, content, onScroll, atTop } = usePageScroll();
  // The page is two parts, so the phone can hold the one the finger is on while the other changes its height: a plan made further down
  // brings "When will you leave?" in above it.
  const rest = useRef<ComponentRef<typeof View>>(null);
  const origin = useSharedValue<number | null>(null);
  const [held, setHeld] = useState(0);
  const inFront = useIsFocused();
  const focused = inFront && active;
  const calledOff = detail.status === "ready" && detail.event.status === "called_off";
  // Moving light and running bulbs say that a show is on.
  const lit = focused && atTop && !calledOff;

  const bookUrl =
    detail.status === "ready" && !calledOff && !props.started && !props.rsvpAction ? safeWebUrl(detail.event.ticket_url) : null;
  const book = useRef<ComponentRef<typeof View>>(null);
  const bookFoot = useSharedValue<number | null>(null);
  /** The height of the page's window, null until it is laid out. */
  const tall = useSharedValue<number | null>(null);
  // Also when the top of the page changes its height: a line that comes in above Book moves it and lays nothing of it out again.
  const measureBook = usePlace(book, (_top, foot) => bookFoot.set(foot), content);
  const [docked, setDocked] = useState(false);
  const covered = insets.top + 60;
  const { booked = false } = props;
  const free = dockFoot(insets.bottom);
  useAnimatedReaction(
    () => {
      const foot = bookFoot.get();
      const height = tall.get();
      if (foot === null) return false;
      // Coming up from below, Book passes behind the docked one, and that one goes when Book stands where it stood. A page pulled down
      // past its top does not count as one that Book has left.
      return scroll.get() + covered > foot || (!booked && height !== null && foot > Math.max(0, scroll.get()) + height - free);
    },
    (now, before) => {
      // The first look can come after Book is measured.
      if (now !== (before ?? false)) scheduleOnRN(setDocked, now);
    },
  );

  const clock = useLoopClock(lit || (focused && docked), PAGE_REST);

  // Where the finger last came down, in shares of the window: a ripple opens from the button that called for it.
  const touched = useRef<{ x?: number; y?: number }>({});
  const [ripple, setRipple] = useState<{ at: { x?: number; y?: number }; id: number } | null>(null);
  const wash = () => setRipple({ at: touched.current, id: Date.now() });

  return (
    <EventPageContext value={{ scroll, ended, content, wash }}>
      <View
        className="flex-1 bg-bg"
        onTouchStart={({ nativeEvent }) => {
          touched.current = { x: nativeEvent.pageX / window.width, y: nativeEvent.pageY / window.height };
        }}
      >
        <PageLight on={lit} scroll={scroll} />
        {/* Before the page in the order a screen reader follows, and drawn over it. */}
        <TopBar
          title={event.title}
          scroll={scroll}
          left={<IconButton icon={CaretLeft} label={common.back} onPress={props.onBack} onPhoto testID="back" />}
          right={props.shareAction}
        />
        <Animated.ScrollView
          onScroll={onScroll}
          onLayout={({ nativeEvent }) => tall.set(nativeEvent.layout.height)}
          scrollEventThrottle={16}
          maintainVisibleContentPosition={{ minIndexForVisible: held }}
          testID="event-scroll"
        >
          <View ref={content} collapsable={false} onLayout={measureBook} onTouchStartCapture={() => setHeld(0)} testID="event-top">
            <Top>
              <ZoomInto>
                <Hero poster={{ title: event.title, category: event.category, imageUrl: event.image_url }} scroll={scroll} />
              </ZoomInto>
              <Marquee when={formatEventWhen(event.starts_at_local).toUpperCase()} clock={clock} />
              {host ? <HostRow name={host.name} onPress={() => props.onOpenHost(host.id)} /> : null}
            </Top>
            {detail.status === "ready" && calledOff ? (
              <View className="gap-4 px-4 pt-4">
                <CalledOff event={detail.event} onOpenLink={props.onOpenLink} />
              </View>
            ) : detail.status === "ready" ? (
              <View className="gap-4 px-4 pt-4">
                <ToTicket
                  {...props}
                  event={detail.event}
                  ticket={
                    <TicketStub
                      event={detail.event}
                      clock={clock}
                      book={book}
                      onBookLayout={measureBook}
                      saved={props.saved}
                      started={props.started}
                      bookingAnswer={props.bookingAnswer}
                      rsvpAction={props.rsvpAction}
                      onBook={props.onBook}
                      onToggleSave={props.onToggleSave}
                    />
                  }
                />
              </View>
            ) : detail.read.status === "error" ? (
              <FadeIn>
                <ErrorState kind={detail.read.kind} retrying={detail.read.retrying} onRetry={props.onRetry} />
              </FadeIn>
            ) : (
              <View accessible accessibilityLabel={copy.loading} accessibilityState={{ busy: true }} testID="event-loading">
                <Waiting className="gap-3 px-4 pt-3.5">
                  <View className="h-4 w-3/4 rounded-pill bg-skeleton" />
                  <View className="h-3 w-1/2 rounded-pill bg-skeleton" />
                </Waiting>
              </View>
            )}
          </View>
          <View
            ref={rest}
            collapsable={false}
            className="pb-6"
            onLayout={({ nativeEvent }) => origin.set(nativeEvent.layout.y)}
            onTouchStartCapture={() => setHeld(1)}
            testID="event-rest"
          >
            {detail.status === "ready" && !calledOff ? (
              <EventPageContext value={{ scroll, ended, content: rest, origin, wash }}>
                <View className="gap-4 px-4 pt-4">
                  <AfterTicket {...props} event={detail.event} />
                </View>
              </EventPageContext>
            ) : null}
            {/* The end of the page clears the home indicator itself, and the docked Book where there is one. */}
            <View style={{ height: insets.bottom + (bookUrl ? DOCK : 0) }} />
          </View>
        </Animated.ScrollView>
        {docked && bookUrl && detail.status === "ready" ? (
          <BookDock url={bookUrl} source={detail.event.source.name} clock={clock} onBook={props.onBook} />
        ) : null}
        {ripple ? <Ripple key={ripple.id} {...ripple.at} end="wash" onDone={() => setRipple(null)} /> : null}
      </View>
    </EventPageContext>
  );
}

type DetailsProps = Pick<
  EventViewProps,
  | "change"
  | "holiday"
  | "checked"
  | "started"
  | "today"
  | "seriesFollow"
  | "rsvpAction"
  | "leaveTime"
  | "gettingHome"
  | "goingAloneAction"
  | "reviewAction"
  | "reviews"
  | "onOpenLink"
> & {
  event: ApiEventDetail;
};

const whenOf = ({ startsAt, isAllDay }: { startsAt: string; isAllDay: boolean }) => (isAllDay ? istDay(startsAt) : istWhen(startsAt));

/** What moved, one line each. */
function Changed({ change }: { change: EventChange }) {
  const { time, place, backOn } = change;
  const lines = [
    backOn ? copy.change.backOn : null,
    time ? copy.change.time(whenOf(time.was), whenOf(time.now)) : null,
    place ? copy.change.place(place.was, place.now) : null,
  ];
  return (
    <Section testID="event-changed">
      <Note icon={ArrowsClockwise} live>
        {lines.filter(Boolean).join("\n")}
      </Note>
    </Section>
  );
}

/** The page of an event that is not happening: it says so, and keeps what tells the person which event it was. Nothing on it leads to going. */
function CalledOff({ event, onOpenLink }: { event: ApiEventDetail; onOpenLink: (url: string) => void }) {
  return (
    <>
      <Section testID="event-called-off">
        <Note icon={CalendarX} live>
          {copy.calledOff}
        </Note>
      </Section>
      {event.venue.name ? (
        <Section>
          <Text variant="title" className="text-muted">
            {event.venue.name}
          </Text>
        </Section>
      ) : null}
      <Credit event={event} onOpenLink={onOpenLink} />
    </>
  );
}

/** Down to the ticket stub and when to leave. */
function ToTicket({ event, ticket, ...props }: DetailsProps & { ticket: ReactNode }) {
  const findUs = event.newcomer.find_us ?? null;
  return (
    <>
      {props.change && !props.started ? <Changed change={props.change} /> : null}
      {props.holiday && !props.started ? (
        <Section testID="event-holiday">
          <Text variant="body" className="text-muted">
            {props.holiday}
          </Text>
        </Section>
      ) : null}
      {event.series ? (
        <Section className="gap-2">
          <View className="flex-row items-center gap-3" testID="event-repeats">
            <LitBadge icon={Repeat} />
            <Text variant="body" className="flex-1">
              {event.series.repeats ? copy.repeats(event.series.repeats) : copy.repeatsPlain}
            </Text>
          </View>
          {props.seriesFollow}
        </Section>
      ) : null}
      <TagChips tags={event.tags} />
      {props.rsvpAction && event.description ? (
        <Section>
          <Text variant="body" testID="event-description">
            {event.description}
          </Text>
        </Section>
      ) : null}
      {props.today && findUs ? <FindThem line={findUs} /> : null}
      {ticket}
      {props.leaveTime}
    </>
  );
}

function AfterTicket({ event, ...props }: DetailsProps) {
  const findUs = event.newcomer.find_us ?? null;
  return (
    <>
      {props.gettingHome}
      {/* Once the event is over there is nobody to find. */}
      <GoingAlone newcomer={event.newcomer} findUs={props.today || props.started ? null : findUs} />
      {props.goingAloneAction}
      {props.reviewAction}
      {props.reviews}
      <View>
        <Credit event={event} onOpenLink={props.onOpenLink} />
        {props.checked ? (
          <Section>
            <Text variant="meta" className="text-muted" testID="event-checked">
              {props.checked}
            </Text>
          </Section>
        ) : null}
      </View>
    </>
  );
}

/** The event page: poster, date band, host, that a holiday break is on, tags, how to find the host on the day, ticket stub with Book (or "I'm coming") and Save, when to leave, getting home, the going-alone notes, reviews and the credit. */
export function EventView(props: EventViewProps) {
  const { detail } = props;
  const [first] = useState(detail.status);
  if (detail.status === "ready" || detail.status === "listed") {
    return (
      <View className="flex-1 bg-bg" testID="event">
        <EventPage {...props} detail={detail} first={first} />
      </View>
    );
  }
  return (
    <SafeAreaView className="flex-1 bg-bg" testID="event">
      <BackBar onBack={props.onBack} />
      {detail.status === "loading" ? (
        <View accessible accessibilityLabel={copy.loading} accessibilityState={{ busy: true }} testID="event-loading">
          <Waiting className="gap-3 px-4">
            <View className="h-72 rounded-card bg-skeleton" />
            <View className="h-4 w-3/4 rounded-pill bg-skeleton" />
            <View className="h-3 w-1/2 rounded-pill bg-skeleton" />
          </Waiting>
        </View>
      ) : detail.status === "not_found" ? (
        <FadeIn className="flex-1">
          <EmptyState
            icon={Compass}
            title={copy.notFound.title}
            body={copy.notFound.body}
            action={{ title: copy.notFound.action, onPress: props.onSeeEvents }}
          />
        </FadeIn>
      ) : (
        <FadeIn className="flex-1">
          <ErrorState kind={detail.kind} retrying={detail.retrying} onRetry={props.onRetry} />
        </FadeIn>
      )}
    </SafeAreaView>
  );
}
