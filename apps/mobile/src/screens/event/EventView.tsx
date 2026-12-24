import type { ApiEventDetail, EventNewcomer } from "@turnout/contract/events";
import { HOST_APP_NAMES, hostApp } from "@turnout/contract/hostLink";
import { ArrowSquareOut, BookmarkSimple, CaretLeft, Compass, Repeat, UsersThree } from "phosphor-react-native";
import type { ReactNode } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { common } from "@/copy/common";
import { event as copy } from "@/copy/event";
import { areaLabel } from "@/model/eventList";
import { formatEventWhen, priceFrom } from "@/model/eventTime";
import { safeWebUrl } from "@/model/externalLink";
import { tagLabels } from "@/model/tags";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { Poster } from "@/ui/Poster";
import { Button } from "@/ui/primitives/Button";
import { Icon } from "@/ui/primitives/Icon";
import { IconButton } from "@/ui/primitives/IconButton";
import { dimOnPress } from "@/ui/primitives/press";
import { Row } from "@/ui/primitives/Row";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { displayFaceStyle } from "@/ui/textScale";

export type EventDetailState =
  | { status: "loading" }
  | { status: "not_found" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]> }
  | { status: "ready"; event: ApiEventDetail };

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
  /** "Did you book?", above the Book button in the ticket stub. Owned by the screen, like the review action. */
  bookingAnswer?: ReactNode;
  /** "I'm coming" and the way to the host, in Book's place for an event with no booking page. Owned by the screen. */
  rsvpAction?: ReactNode;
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
}

const BULBS = Array.from({ length: 28 }, (_, index) => `bulb-${index}`);

/** The date band. A loud moment (one of two), dark in both themes. The bulbs are for looks only and hidden from screen readers. */
function Marquee({ when }: { when: string }) {
  const row = (
    <View className="h-1 flex-row justify-between px-2.5" accessible={false}>
      {BULBS.map((id) => (
        <View key={id} className="size-1 rounded-pill bg-on-photo opacity-80" />
      ))}
    </View>
  );
  return (
    <View
      accessible
      accessibilityLabel={when}
      className="h-14 justify-between border-b border-line bg-marquee py-1.5"
      testID="event-marquee"
      importantForAccessibility="yes"
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {row}
      </View>
      <Text variant="display-band" className="text-center uppercase text-on-photo" tabular importantForAccessibility="no">
        {when}
      </Text>
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {row}
      </View>
    </View>
  );
}

function Facts({ event }: { event: ApiEventDetail }) {
  const price = priceFrom(event);
  const area = areaLabel(event.venue.area);
  return (
    <View className="flex-row items-center justify-between gap-3 px-4 pb-3.5 pt-3">
      <View className="min-w-0 flex-1">
        <Text variant="control" className="font-semibold" numberOfLines={2}>
          {event.venue.name ?? area}
        </Text>
        {event.venue.name ? (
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
            className="font-display font-extrabold"
            style={displayFaceStyle("display-numeral", 28)}
          >
            {price.amount}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The ticket stub: venue and price over a dashed tear line, then Book (opens the browser tab) and Save until the event starts. With no
 * booking page, "I'm coming" is in Book's place.
 */
function TicketStub({
  event,
  saved,
  started,
  bookingAnswer,
  rsvpAction,
  onBook,
  onToggleSave,
}: Pick<EventViewProps, "saved" | "started" | "bookingAnswer" | "rsvpAction" | "onBook" | "onToggleSave"> & { event: ApiEventDetail }) {
  const ticketUrl = safeWebUrl(event.ticket_url);
  const source = event.source.name;
  return (
    <View accessible={false} className="overflow-hidden rounded-card border border-line bg-surface" testID="event-ticket">
      <Facts event={event} />
      {started ? null : (
        <>
          <View accessible={false} className="mx-3.5 border-t border-dashed border-line" />
          <View className="gap-2.5 px-3.5 pb-3.5 pt-3">
            {rsvpAction ?? (
              <>
                {bookingAnswer}
                {ticketUrl ? (
                  <Button
                    title={source ? copy.book(source) : copy.bookFallback}
                    accessibilityLabel={source ? copy.bookLabel(source) : copy.bookLabelFallback}
                    icon={ArrowSquareOut}
                    onPress={() => onBook(ticketUrl)}
                    testID="event-book"
                  />
                ) : null}
              </>
            )}
            <Button
              variant="secondary"
              title={saved ? copy.saved : copy.save}
              accessibilityLabel={saved ? copy.savedLabel : copy.saveLabel}
              accessibilityState={{ selected: saved }}
              icon={BookmarkSimple}
              onPress={onToggleSave}
              testID="event-save"
            />
          </View>
        </>
      )}
    </View>
  );
}

function TagChips({ tags }: { tags: readonly string[] }) {
  const labels = tagLabels(tags);
  if (labels.length === 0) return null;
  return (
    <View
      className="flex-row flex-wrap gap-2"
      accessible
      accessibilityLabel={`${copy.tagsLabel}: ${labels.map((t) => t.label).join(", ")}`}
      testID="event-tags"
    >
      {labels.map((tag) => (
        <View key={tag.id} className="rounded-pill border border-line px-3 py-1">
          <Text variant="label">{tag.label}</Text>
        </View>
      ))}
    </View>
  );
}

/** The newcomer details, one line each. Nothing at all when the host has written none. */
function GoingAlone({ newcomer }: { newcomer: EventNewcomer }) {
  const g = copy.goingAlone;
  const lines = [
    newcomer.skill_level ? { key: "skill", label: g.skill, value: g.skillLevel[newcomer.skill_level] } : null,
    newcomer.what_to_bring ? { key: "bring", label: g.bring, value: newcomer.what_to_bring } : null,
    newcomer.typical_size ? { key: "size", label: g.size, value: g.typicalSize[newcomer.typical_size] } : null,
    newcomer.languages.length > 0 ? { key: "languages", label: g.languages, value: newcomer.languages.join(", ") } : null,
  ].filter((line) => line !== null);
  if (newcomer.note === null && lines.length === 0) return null;
  return (
    <View className="gap-2.5 rounded-card bg-surface-raised p-4" testID="event-going-alone">
      <View className="flex-row items-center gap-2">
        <Icon icon={UsersThree} size="sm" tone="muted" />
        <Text variant="title" accessibilityRole="header">
          {g.title}
        </Text>
      </View>
      {newcomer.note ? <Text variant="body">{newcomer.note}</Text> : null}
      {lines.map((line) => (
        <View key={line.key} accessible accessibilityLabel={`${line.label}: ${line.value}`}>
          <Text variant="label" className="text-muted">
            {line.label}
          </Text>
          <Text variant="body">{line.value}</Text>
        </View>
      ))}
    </View>
  );
}

function Credit({ event, onOpenLink }: { event: ApiEventDetail; onOpenLink: (url: string) => void }) {
  const sourceUrl = safeWebUrl(event.source.url);
  const app = hostApp(sourceUrl);
  const name = app ? HOST_APP_NAMES[app] : event.source.name;
  if (!name) return null;
  if (!sourceUrl) {
    return (
      <Text variant="meta" className="mt-1 text-muted" testID="event-credit">
        {copy.credit(name)}
      </Text>
    );
  }
  return (
    <View className="mt-0.5 flex-row items-center gap-1" testID="event-credit">
      <Text variant="meta" className="text-muted">
        {app ? copy.hostCreditPrefix : copy.creditPrefix}
      </Text>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={app ? copy.hostCreditLabel(name) : copy.creditLabel(name)}
        onPress={() => onOpenLink(sourceUrl)}
        className="min-h-11 justify-center"
        style={dimOnPress}
        testID="event-source"
      >
        <Text variant="meta" className="underline">
          {name}
        </Text>
      </Pressable>
    </View>
  );
}

function ReadyEvent({ event, ...props }: EventViewProps & { event: ApiEventDetail }) {
  const insets = useSafeAreaInsets();
  const host = event.organiser;
  return (
    <View className="flex-1 bg-bg">
      <ScrollView contentContainerClassName="pb-6">
        <View>
          <Poster variant="hero" title={event.title} category={event.category} imageUrl={event.image_url} className="rounded-none" />
          <View className="absolute left-2" style={{ top: insets.top + 4 }}>
            <IconButton icon={CaretLeft} label={common.back} onPress={props.onBack} onPhoto testID="back" />
          </View>
          {props.shareAction ? (
            <View className="absolute right-2" style={{ top: insets.top + 4 }}>
              {props.shareAction}
            </View>
          ) : null}
        </View>
        <Marquee when={formatEventWhen(event.starts_at_local).toUpperCase()} />
        {host ? (
          <Row
            title={copy.host(host.name)}
            accessibilityLabel={copy.hostLabel(host.name)}
            icon={UsersThree}
            caret
            onPress={() => props.onOpenHost(host.id)}
            testID="event-host"
          />
        ) : null}
        <View className="gap-3.5 px-4 pt-3.5">
          {event.series ? (
            <View>
              <View className="flex-row items-center gap-2" testID="event-repeats">
                <Icon icon={Repeat} size="sm" tone="muted" />
                <Text variant="meta" className="flex-1 text-muted">
                  {event.series.repeats ? copy.repeats(event.series.repeats) : copy.repeatsPlain}
                </Text>
              </View>
              {props.seriesFollow}
            </View>
          ) : null}
          <TagChips tags={event.tags} />
          {props.rsvpAction && event.description ? (
            <Text variant="body" testID="event-description">
              {event.description}
            </Text>
          ) : null}
          <TicketStub
            event={event}
            saved={props.saved}
            started={props.started}
            bookingAnswer={props.bookingAnswer}
            rsvpAction={props.rsvpAction}
            onBook={props.onBook}
            onToggleSave={props.onToggleSave}
          />
          <GoingAlone newcomer={event.newcomer} />
          {props.goingAloneAction}
          {props.reviewAction}
          {props.reviews}
          <Credit event={event} onOpenLink={props.onOpenLink} />
        </View>
        {/* With no bar docked below, the end of the page clears the home indicator itself. */}
        <View style={{ height: insets.bottom }} />
      </ScrollView>
    </View>
  );
}

/** The event page: poster, date band, host, tags, ticket stub with Book (or "I'm coming") and Save, the going-alone notes, reviews and the credit. */
export function EventView(props: EventViewProps) {
  const { detail } = props;
  if (detail.status === "ready") {
    return (
      <View className="flex-1 bg-bg" testID="event">
        <ReadyEvent {...props} event={detail.event} />
      </View>
    );
  }
  return (
    <SafeAreaView className="flex-1 bg-bg" testID="event">
      <BackBar onBack={props.onBack} />
      {detail.status === "loading" ? (
        <View
          className="gap-3 px-4"
          accessible
          accessibilityLabel={copy.loading}
          accessibilityState={{ busy: true }}
          testID="event-loading"
        >
          <View className="h-72 rounded-card bg-skeleton" />
          <View className="h-4 w-3/4 rounded-pill bg-skeleton" />
          <View className="h-3 w-1/2 rounded-pill bg-skeleton" />
        </View>
      ) : detail.status === "not_found" ? (
        <EmptyState
          icon={Compass}
          title={copy.notFound.title}
          body={copy.notFound.body}
          action={{ title: copy.notFound.action, onPress: props.onSeeEvents }}
        />
      ) : (
        <ErrorState kind={detail.kind} onRetry={props.onRetry} />
      )}
    </SafeAreaView>
  );
}
