import type { Follow, GoneSave, SavedEvent } from "@turnout/contract/app/activity";
import { BookmarkSimple, Repeat, UsersThree } from "phosphor-react-native";
import { type ReactNode, useEffect, useState } from "react";
import { View } from "react-native";
import Animated, { LinearTransition, withTiming } from "react-native-reanimated";
import { saved as copy } from "@/copy/saved";
import { areaLabel } from "@/model/eventList";
import { istDay, istWhen } from "@/model/planTime";
import { SHADOW, Tear } from "@/screens/home/EventCard";
import { useWave, type Wave, WaveRow } from "@/screens/home/wave";
import { LitPage, LitTitle, useLitPage } from "@/screens/LitPage";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { EDGE, IconWell } from "@/ui/IconWell";
import { LitCard } from "@/ui/LitCard";
import { LitIcon } from "@/ui/LitIcon";
import { Button } from "@/ui/primitives/Button";
import { Row } from "@/ui/primitives/Row";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { TicketRow } from "./TicketRow";

export type SavedState =
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean }
  | { status: "ready"; saves: (SavedEvent | GoneSave)[]; hosts: Follow[]; series: Follow[] };

export interface SavedViewProps {
  state: SavedState;
  onOpenEvent: (eventId: string) => void;
  onOpenHost: (hostId: string) => void;
  /** Takes an event that is not listed any more out of Saved. It has no Save button of its own to do that. */
  onRemove: (event: SavedEvent) => void;
  onUnfollowSeries: (follow: Follow) => void;
  onFindEvents: () => void;
  onRetry: () => void;
}

/** "Sat 7 Nov, 7:00 PM, Kondapur": the day (and time unless it is all day), then the venue or the area when the server sent one. */
export function savedLine(event: SavedEvent): string {
  const when = event.isAllDay ? istDay(event.startsAt) : istWhen(event.startsAt);
  const where = event.venueName ?? (event.area ? areaLabel(event.area) : null);
  return [when, where].filter(Boolean).join(", ");
}

function idsOf(state: SavedState): string[] {
  if (state.status !== "ready") return [];
  return [...state.saves.map((event) => event.eventId), ...[...state.hosts, ...state.series].map((follow) => follow.id)];
}

/** The system's slide back to this page is over by now, so a ticket that leaves is seen leaving. */
const ARRIVED_MS = 450;

/** What is under a row that was taken out springs up into its place, once the row is on its way. */
const close = LinearTransition.delay(150).springify().damping(17).stiffness(170).mass(0.9);

/** A row taken out is pulled off to the side. */
function pulledOff() {
  "worklet";
  const timing = { duration: 340 };
  return {
    initialValues: { opacity: 1, transform: [{ translateX: 0 }, { rotate: "0deg" }, { scale: 1 }] },
    animations: {
      opacity: withTiming(0, timing),
      transform: [{ translateX: withTiming(220, timing) }, { rotate: withTiming("9deg", timing) }, { scale: withTiming(0.92, timing) }],
    },
  };
}

/** Each lies over the next, so one that is pulled off is not covered by those that close up under it. */
function Item({ wave, index, children }: { wave: Wave; index: number; children: ReactNode }) {
  return (
    <Animated.View layout={close} exiting={pulledOff} style={{ zIndex: -index }}>
      <WaveRow wave={wave} index={index}>
        {children}
      </WaveRow>
    </Animated.View>
  );
}

function Heading({ wave, index, children }: { wave: Wave; index: number; children: string }) {
  return (
    <Animated.View layout={close}>
      <WaveRow wave={wave} index={index}>
        <Text variant="title" className="px-4" accessibilityRole="header">
          {children}
        </Text>
      </WaveRow>
    </Animated.View>
  );
}

/** A ticket with nothing printed on it yet, with the way to fill it on the stub. */
function EmptyTicket({ onPress }: { onPress: () => void }) {
  return (
    <View className="mx-4 rounded-featured" style={{ boxShadow: SHADOW }}>
      <View className="items-center overflow-hidden rounded-t-featured bg-surface-raised pb-3" style={{ boxShadow: EDGE }}>
        <LitIcon icon={BookmarkSimple} />
        <Text variant="title-large" className="px-4 text-center text-on-photo">
          {copy.noEvents}
        </Text>
      </View>
      <Tear />
      <View className="rounded-b-featured bg-surface-raised px-4 pb-4 pt-2">
        <Button title={copy.findEvents} onPress={onPress} />
      </View>
    </View>
  );
}

/** A saved event. One that is not listed any more says why, as far as we know, and has a way out under it. */
function SavedTicket({ event, onOpen, onRemove }: { event: SavedEvent | GoneSave; onOpen: () => void; onRemove: () => void }) {
  const status = "status" in event ? event.status : null;
  return (
    <>
      <TicketRow
        from="saved"
        eventId={event.eventId}
        title={event.title}
        category={event.category ?? ""}
        line={savedLine(event)}
        note={status === "called_off" ? copy.calledOff : status === "delisted" ? copy.delisted : undefined}
        day={istDay(event.startsAt)}
        onPress={status === "delisted" ? undefined : onOpen}
        testID={`saved-event-${event.eventId}`}
      />
      {status ? (
        <View className="items-end px-4">
          <TextButton title={copy.remove} accessibilityLabel={copy.removeLabel(event.title)} onPress={onRemove} />
        </View>
      ) : null}
    </>
  );
}

/** A followed series: no page of its own to open, so the row carries Unfollow instead of a caret. */
function SeriesRow({ follow, onUnfollow }: { follow: Follow; onUnfollow: () => void }) {
  return (
    <View className="flex-row items-center gap-3 py-1.5 pl-4 pr-1" testID={`saved-series-${follow.id}`}>
      <IconWell icon={Repeat} />
      <View className="flex-1">
        <Text variant="control" className="font-semibold">
          {follow.name}
        </Text>
        <Text variant="meta" className="text-muted">
          {copy.seriesSub}
        </Text>
      </View>
      <TextButton title={copy.unfollow} accessibilityLabel={copy.unfollowLabel(follow.name)} onPress={onUnfollow} />
    </View>
  );
}

/**
 * The Saved tab: the events the member saved as tickets, the hosts they follow, each section with its own way back to Events when
 * empty, and the series they follow when there are any (a series is followed from its event page). An event taken out on its own page is
 * still here on the way back, and leaves once this page is in front.
 */
export function SavedView({ state, onOpenEvent, onOpenHost, onRemove, onUnfollowSeries, onFindEvents, onRetry }: SavedViewProps) {
  const page = useLitPage();
  const { settled, focused } = page;
  const [shown, setShown] = useState(state);
  const [arrived, setArrived] = useState(focused);
  useEffect(() => {
    const timer = setTimeout(() => setArrived(focused), focused ? ARRIVED_MS : 0);
    return () => clearTimeout(timer);
  }, [focused]);
  // Only what leaves waits to be seen leaving: an event just saved is on the page's first frame.
  const now = idsOf(state);
  if (shown !== state && (arrived || idsOf(shown).every((id) => now.includes(id)))) setShown(state);
  const rows = useWave({ on: shown.status, settled, ready: shown.status !== "loading", lit: true, delay: 0 });
  return (
    <LitPage page={page} testID="saved">
      <LitTitle page={page} title={copy.title} />
      <View className="h-4" />
      {shown.status === "loading" ? (
        <View accessibilityLabel={copy.loading}>
          <SkeletonRow card />
          <SkeletonRow card />
        </View>
      ) : null}
      {shown.status === "error" ? (
        <WaveRow wave={rows} index={0} still className="grow">
          <ErrorState kind={shown.kind} retrying={shown.retrying} onRetry={onRetry} />
        </WaveRow>
      ) : null}
      {shown.status === "ready" ? (
        <View className="gap-8">
          <View className="gap-3.5">
            <Heading wave={rows} index={0}>
              {copy.events}
            </Heading>
            {shown.saves.length === 0 ? (
              <WaveRow wave={rows} index={1}>
                <EmptyTicket onPress={onFindEvents} />
              </WaveRow>
            ) : null}
            {shown.saves.map((event, index) => (
              <Item key={event.eventId} wave={rows} index={index + 1}>
                <SavedTicket event={event} onOpen={() => onOpenEvent(event.eventId)} onRemove={() => onRemove(event)} />
              </Item>
            ))}
          </View>
          <View className="gap-1.5">
            <Heading wave={rows} index={3}>
              {copy.hosts}
            </Heading>
            {shown.hosts.length === 0 ? (
              <Animated.View layout={close}>
                <WaveRow wave={rows} index={4} className="mx-4 mt-2">
                  <LitCard on={false} className="gap-3.5 rounded-featured p-4">
                    <View className="flex-row items-center gap-3">
                      <IconWell icon={UsersThree} />
                      <Text variant="control" className="flex-1 font-semibold">
                        {copy.noHosts}
                      </Text>
                    </View>
                    <Button variant="secondary" title={copy.findHosts} onPress={onFindEvents} />
                  </LitCard>
                </WaveRow>
              </Animated.View>
            ) : null}
            {shown.hosts.map((follow, index) => (
              <Item key={follow.id} wave={rows} index={index + 4}>
                <Row icon={UsersThree} title={follow.name} caret onPress={() => onOpenHost(follow.id)} testID={`saved-host-${follow.id}`} />
              </Item>
            ))}
          </View>
          {shown.series.length > 0 ? (
            <View className="gap-1.5">
              <Heading wave={rows} index={5}>
                {copy.series}
              </Heading>
              {shown.series.map((follow, index) => (
                <Item key={follow.id} wave={rows} index={index + 6}>
                  <SeriesRow follow={follow} onUnfollow={() => onUnfollowSeries(follow)} />
                </Item>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </LitPage>
  );
}
