import type { Follow, SavedEvent } from "@turnout/contract/app/activity";
import { Bookmark, UsersThree } from "phosphor-react-native";
import { ScrollView, View } from "react-native";
import { saved as copy } from "@/copy/saved";
import { areaLabel } from "@/model/eventList";
import { istDay, istWhen } from "@/model/planTime";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { Reveal } from "@/ui/motion";
import { Row } from "@/ui/primitives/Row";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { SkeletonRow } from "@/ui/SkeletonRow";

export type SavedState =
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]> }
  | { status: "ready"; saves: SavedEvent[]; hosts: Follow[] };

export interface SavedViewProps {
  state: SavedState;
  onOpenEvent: (eventId: string) => void;
  onOpenHost: (hostId: string) => void;
  onFindEvents: () => void;
  onRetry: () => void;
}

/** "Sat 7 Nov, 7:00 PM, Kondapur": the day (and time unless it is all day), then the venue or the area when the server sent one. */
export function savedLine(event: SavedEvent): string {
  const when = event.isAllDay ? istDay(event.startsAt) : istWhen(event.startsAt);
  const where = event.venueName ?? (event.area ? areaLabel(event.area) : null);
  return [when, where].filter(Boolean).join(", ");
}

function EmptyLine({ text, action, onPress }: { text: string; action: string; onPress: () => void }) {
  return (
    <View className="items-start px-4">
      <Text variant="body" className="text-muted">
        {text}
      </Text>
      <TextButton title={action} link onPress={onPress} className="px-0" />
    </View>
  );
}

/** The Saved tab: the events the member saved and the hosts they follow, each section with its own way back to Events when empty. */
export function SavedView({ state, onOpenEvent, onOpenHost, onFindEvents, onRetry }: SavedViewProps) {
  return (
    <SafeAreaView className="flex-1 bg-bg" edges={["top"]} testID="saved">
      <Text variant="title-large" className="px-4 pb-2 pt-4" accessibilityRole="header">
        {copy.title}
      </Text>
      {state.status === "loading" ? (
        <View accessibilityLabel={copy.loading} className="px-4">
          <SkeletonRow />
          <SkeletonRow />
        </View>
      ) : null}
      {state.status === "error" ? <ErrorState kind={state.kind} onRetry={onRetry} /> : null}
      {state.status === "ready" ? (
        <ScrollView contentContainerClassName="gap-6 pb-8" contentInsetAdjustmentBehavior="automatic">
          <View className="gap-1">
            <Text variant="title" className="px-4" accessibilityRole="header">
              {copy.events}
            </Text>
            {state.saves.length === 0 ? <EmptyLine text={copy.noEvents} action={copy.findEvents} onPress={onFindEvents} /> : null}
            {state.saves.map((event, index) => (
              <Reveal key={event.eventId} index={index}>
                <Row
                  icon={Bookmark}
                  title={event.title}
                  sub={savedLine(event)}
                  caret
                  onPress={() => onOpenEvent(event.eventId)}
                  testID={`saved-event-${event.eventId}`}
                />
              </Reveal>
            ))}
          </View>
          <View className="gap-1">
            <Text variant="title" className="px-4" accessibilityRole="header">
              {copy.hosts}
            </Text>
            {state.hosts.length === 0 ? <EmptyLine text={copy.noHosts} action={copy.findHosts} onPress={onFindEvents} /> : null}
            {state.hosts.map((follow, index) => (
              <Reveal key={follow.id} index={index}>
                <Row icon={UsersThree} title={follow.name} caret onPress={() => onOpenHost(follow.id)} testID={`saved-host-${follow.id}`} />
              </Reveal>
            ))}
          </View>
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}
