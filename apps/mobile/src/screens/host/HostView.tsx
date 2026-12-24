import type { ApiEvent, EventNewcomer, OrganiserDetail } from "@turnout/contract/events";
import { ArrowSquareOut, CalendarBlank, Check, Compass, InstagramLogo, Plus, Repeat, ShareNetwork } from "phosphor-react-native";
import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { host as copy } from "@/copy/host";
import { formatEventWhen } from "@/model/eventTime";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { Enter, Reveal } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Note } from "@/ui/primitives/Note";
import { Row } from "@/ui/primitives/Row";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { RatingRollup } from "@/ui/RatingRollup";
import { SkeletonRow } from "@/ui/SkeletonRow";

export type HostState =
  | { status: "loading" }
  /** `followed` is the host's name when the member follows them, so they can stop: null when there is nothing to stop. */
  | { status: "not_found"; followed: string | null }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]> }
  | { status: "ready"; host: OrganiserDetail };

export type HostDates = { status: "loading" } | { status: "error" } | { status: "ready"; events: ApiEvent[] };

export interface HostViewProps {
  state: HostState;
  dates: HostDates;
  following: boolean;
  onToggleFollow: () => void;
  onOpenEvent: (eventId: string) => void;
  onOpenLink: (link: "website" | "instagram", url: string) => void;
  /** Opens the share sheet with the host's public page. */
  onShare: () => void;
  onBack: () => void;
  onRetry: () => void;
  onSeeEvents: () => void;
}

/** The server keeps the Instagram handle ("boardroomclub"); an address someone pasted in full is kept as it is. */
export function instagramUrl(handle: string): string {
  return /^https?:\/\//.test(handle) ? handle : `https://www.instagram.com/${encodeURIComponent(handle.replace(/^@/, ""))}/`;
}

/** The newcomer facts as short lines, only those the host gave. */
export function newcomerLines(newcomer: EventNewcomer): string[] {
  return [
    ...(newcomer.skill_level ? [copy.skill[newcomer.skill_level]] : []),
    ...(newcomer.typical_size ? [copy.size[newcomer.typical_size]] : []),
    ...(newcomer.what_to_bring ? [copy.bring(newcomer.what_to_bring)] : []),
    ...(newcomer.languages.length ? [copy.languages(newcomer.languages.join(", "))] : []),
  ];
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3 px-4">
      <Text variant="title" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function GoingAlone({ newcomer }: { newcomer: EventNewcomer }) {
  const lines = newcomerLines(newcomer);
  if (!newcomer.note && lines.length === 0) return null;
  return (
    <Section title={copy.goingAlone}>
      {newcomer.note ? <Text variant="body">{newcomer.note}</Text> : null}
      {lines.map((line) => (
        <Text key={line} variant="body" className="text-muted">
          {line}
        </Text>
      ))}
    </Section>
  );
}

function Dates({ dates, onOpenEvent }: Pick<HostViewProps, "dates" | "onOpenEvent">) {
  if (dates.status === "loading") return <SkeletonRow />;
  if (dates.status === "error") return <Note icon={CalendarBlank}>{copy.datesFailed}</Note>;
  if (dates.events.length === 0) return <Note icon={CalendarBlank}>{copy.noDates}</Note>;
  return (
    <View className="-mx-4">
      {dates.events.map((event, index) => (
        <Reveal key={event.id} index={index}>
          <Row
            title={event.title}
            sub={[formatEventWhen(event.starts_at_local), event.venue.name].filter(Boolean).join(", ")}
            caret
            onPress={() => onOpenEvent(event.id)}
            testID={`host-event-${event.id}`}
          />
        </Reveal>
      ))}
    </View>
  );
}

function FollowButton({ name, following, onToggleFollow }: { name: string } & Pick<HostViewProps, "following" | "onToggleFollow">) {
  return (
    <Button
      variant={following ? "secondary" : "primary"}
      icon={following ? Check : Plus}
      title={following ? copy.following : copy.follow}
      accessibilityLabel={following ? copy.followingLabel(name) : copy.followLabel(name)}
      accessibilityState={{ selected: following }}
      onPress={onToggleFollow}
      testID="host-follow"
    />
  );
}

function Ready({ host, ...props }: Omit<HostViewProps, "state" | "onRetry" | "onBack" | "onSeeEvents"> & { host: OrganiserDetail }) {
  const { following, onToggleFollow, onOpenLink, onShare, dates, onOpenEvent } = props;
  return (
    <ScrollView contentContainerClassName="gap-6 pb-8">
      <Enter className="gap-3 px-4">
        <Text variant="display" accessibilityRole="header">
          {host.name}
        </Text>
        <View className="flex-row flex-wrap gap-1">
          {host.instagram ? (
            <TextButton
              icon={InstagramLogo}
              title={copy.instagram}
              accessibilityLabel={copy.linkLabel(copy.instagram)}
              onPress={() => onOpenLink("instagram", instagramUrl(host.instagram ?? ""))}
              className="px-0 pr-3"
            />
          ) : null}
          {host.website ? (
            <TextButton
              icon={ArrowSquareOut}
              title={copy.website}
              accessibilityLabel={copy.linkLabel(copy.website)}
              onPress={() => onOpenLink("website", host.website ?? "")}
              className="px-0 pr-3"
            />
          ) : null}
          <TextButton
            icon={ShareNetwork}
            title={copy.share}
            accessibilityLabel={copy.shareLabel(host.name)}
            onPress={onShare}
            className="px-0"
            testID="host-share"
          />
        </View>
        <FollowButton name={host.name} following={following} onToggleFollow={onToggleFollow} />
      </Enter>
      <Section title={copy.upcoming}>
        <Dates dates={dates} onOpenEvent={onOpenEvent} />
      </Section>
      {host.series.some((series) => series.repeats) ? (
        <Section title={copy.repeats}>
          {host.series.map((series) =>
            series.repeats ? (
              <Note key={series.id} icon={Repeat}>
                {series.repeats}
              </Note>
            ) : null,
          )}
        </Section>
      ) : null}
      <GoingAlone newcomer={host.newcomer} />
      <Section title={copy.reviews}>
        <RatingRollup rollup={host.rating} />
      </Section>
    </ScrollView>
  );
}

/** A host's page, B-guide: who they are, follow, their next dates, how going alone works and what members said. */
export function HostView({ state, onBack, onRetry, onSeeEvents, ...props }: HostViewProps) {
  return (
    <SafeAreaView className="flex-1 bg-bg" testID="host-screen">
      <BackBar onBack={onBack} />
      {state.status === "loading" ? (
        <View accessibilityLabel={copy.loading} className="px-4">
          <SkeletonRow />
          <SkeletonRow />
        </View>
      ) : null}
      {state.status === "error" ? <ErrorState kind={state.kind} onRetry={onRetry} /> : null}
      {state.status === "not_found" ? (
        <EmptyState
          icon={Compass}
          title={copy.notFound.title}
          body={copy.notFound.body}
          action={{ title: copy.notFound.action, onPress: onSeeEvents }}
        />
      ) : null}
      {state.status === "not_found" && state.followed !== null ? (
        <View className="px-4 pb-4">
          <FollowButton name={state.followed} following onToggleFollow={props.onToggleFollow} />
        </View>
      ) : null}
      {state.status === "ready" ? <Ready host={state.host} {...props} /> : null}
    </SafeAreaView>
  );
}
