import type { ApiEvent, EventNewcomer, OrganiserDetail } from "@turnout/contract/events";
import { displayFaces } from "@turnout/design-tokens";
import {
  ArrowSquareOut,
  CalendarBlank,
  Check,
  Compass,
  InstagramLogo,
  type Icon as PhosphorIcon,
  Plus,
  Repeat,
  ShareNetwork,
  Star,
  UsersThree,
} from "phosphor-react-native";
import type { ReactNode } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { host as copy } from "@/copy/host";
import { formatEventDay, formatEventWhen } from "@/model/eventTime";
import { useWave, type Wave, WaveRow } from "@/screens/home/wave";
import { LitPage, useLitPage } from "@/screens/LitPage";
import { TicketRow } from "@/screens/saved/TicketRow";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { fade, LIGHT } from "@/ui/fx/light";
import { LitBadge } from "@/ui/LitBadge";
import { LitToggle } from "@/ui/LitToggle";
import { Swap } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Note } from "@/ui/primitives/Note";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { RatingRollup } from "@/ui/RatingRollup";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { fitDisplaySize } from "@/ui/textScale";
import { HostSign } from "./HostSign";

export type HostState =
  | { status: "loading" }
  /** `followed` is the host's name when the member follows them, so they can stop: null when there is nothing to stop. */
  | { status: "not_found"; followed: string | null }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean }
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
    ...(newcomer.food ? [copy.food[newcomer.food]] : []),
    ...(newcomer.alcohol ? [copy.alcohol[newcomer.alcohol]] : []),
    ...(newcomer.taking_part ? [copy.takingPart[newcomer.taking_part]] : []),
    ...(newcomer.what_to_bring ? [copy.bring(newcomer.what_to_bring)] : []),
    ...(newcomer.languages.length ? [copy.languages(newcomer.languages.join(", "))] : []),
  ];
}

interface Lit {
  wave: Wave;
}

function Section({ title, icon, wave, index, children }: Lit & { title: string; icon: PhosphorIcon; index: number; children: ReactNode }) {
  return (
    <WaveRow wave={wave} index={index} className="gap-3.5 px-4">
      <View className="flex-row items-center gap-3">
        <LitBadge icon={icon} />
        <Text variant="title" className="shrink" accessibilityRole="header">
          {title}
        </Text>
      </View>
      {children}
    </WaveRow>
  );
}

function GoingAlone({ newcomer, ...lit }: Lit & { newcomer: EventNewcomer }) {
  const lines = newcomerLines(newcomer);
  if (!newcomer.note && lines.length === 0) return null;
  return (
    <Section title={copy.goingAlone} icon={UsersThree} index={5} {...lit}>
      <View className="gap-2.5 rounded-card border border-line bg-surface p-4">
        {newcomer.note ? <Text variant="body">{newcomer.note}</Text> : null}
        {lines.map((line) => (
          <Text key={line} variant="body" className="text-muted">
            {line}
          </Text>
        ))}
      </View>
    </Section>
  );
}

function Dates({ dates, onOpenEvent }: Pick<HostViewProps, "dates" | "onOpenEvent">) {
  // Below its own heading's padding a placeholder and a ticket reach the page's edges themselves.
  if (dates.status === "loading") {
    return (
      <View className="-mx-4">
        <SkeletonRow card />
      </View>
    );
  }
  if (dates.status === "error") return <Note icon={CalendarBlank}>{copy.datesFailed}</Note>;
  if (dates.events.length === 0) return <Note icon={CalendarBlank}>{copy.noDates}</Note>;
  return (
    <View className="-mx-4 gap-3.5">
      {dates.events.map((event) => (
        <TicketRow
          from="host"
          key={event.id}
          eventId={event.id}
          title={event.title}
          category={event.category}
          line={[formatEventWhen(event.starts_at_local), event.venue.name].filter(Boolean).join(", ")}
          day={formatEventDay(event.starts_at_local)}
          onPress={() => onOpenEvent(event.id)}
          testID={`host-event-${event.id}`}
        />
      ))}
    </View>
  );
}

function FollowButton({ name, following, onToggleFollow }: { name: string } & Pick<HostViewProps, "following" | "onToggleFollow">) {
  return (
    <Button
      variant={following ? "secondary" : "primary"}
      icon={following ? Check : Plus}
      on={following}
      title={following ? copy.following : copy.follow}
      accessibilityLabel={following ? copy.followingLabel(name) : copy.followLabel(name)}
      accessibilityState={{ selected: following }}
      onPress={onToggleFollow}
      testID="host-follow"
    />
  );
}

function Ready({
  host,
  live,
  ...props
}: Omit<HostViewProps, "state" | "onRetry" | "onBack" | "onSeeEvents"> & Lit & { host: OrganiserDetail; live: boolean }) {
  const { following, onToggleFollow, onOpenLink, onShare, dates, onOpenEvent, wave } = props;
  const lit = { wave };
  const window = useWindowDimensions();
  const size = fitDisplaySize(host.name, window.width - 32, "display-poster", 2);
  const [, mid] = LIGHT;
  return (
    <View className="gap-8 pt-1">
      <View className="gap-3.5 px-4">
        <WaveRow wave={wave} index={0}>
          <HostSign name={host.name} following={following} live={live} />
        </WaveRow>
        <WaveRow wave={wave} index={1}>
          <Text
            variant="display"
            allowFontScaling={false}
            className="font-display font-black uppercase text-on-photo"
            style={{ fontSize: size, lineHeight: size * displayFaces["display-poster"].lineHeightRatio }}
            accessibilityRole="header"
          >
            {host.name}
          </Text>
        </WaveRow>
        <WaveRow wave={wave} index={2} className="flex-row flex-wrap gap-1">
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
        </WaveRow>
        <WaveRow wave={wave} index={3}>
          {following ? null : (
            <View
              className="absolute -inset-x-3 -bottom-5 top-1"
              pointerEvents="none"
              style={{ backgroundImage: `radial-gradient(ellipse closest-side, ${fade(mid, 0.4)}, ${fade(mid, 0)})` }}
            />
          )}
          <LitToggle on={following}>
            <FollowButton name={host.name} following={following} onToggleFollow={onToggleFollow} />
          </LitToggle>
        </WaveRow>
      </View>
      <Section title={copy.upcoming} icon={CalendarBlank} index={4} {...lit}>
        <Swap on={dates.status}>
          <Dates dates={dates} onOpenEvent={onOpenEvent} />
        </Swap>
      </Section>
      {host.series.some((series) => series.repeats) ? (
        <Section title={copy.repeats} icon={Repeat} index={5} {...lit}>
          {host.series.map((series) =>
            series.repeats ? (
              <Note key={series.id} icon={Repeat}>
                {series.repeats}
              </Note>
            ) : null,
          )}
        </Section>
      ) : null}
      <GoingAlone newcomer={host.newcomer} {...lit} />
      <Section title={copy.reviews} icon={Star} index={6} {...lit}>
        <RatingRollup rollup={host.rating} />
      </Section>
    </View>
  );
}

/** A host's page, B-guide: who they are, follow, their next dates, how going alone works and what members said. */
export function HostView({ state, onBack, onRetry, onSeeEvents, ...props }: HostViewProps) {
  const page = useLitPage();
  const { bottom } = useSafeAreaInsets();
  const wave = useWave({ on: state.status, settled: page.settled, ready: state.status !== "loading", delay: 0 });
  return (
    <LitPage page={page} x={0.16} bar={<BackBar onBack={onBack} />} testID="host-screen">
      {state.status === "loading" ? (
        <View accessibilityLabel={copy.loading}>
          <SkeletonRow />
          <SkeletonRow card />
        </View>
      ) : null}
      {state.status === "error" ? (
        <WaveRow wave={wave} index={0} still className="grow">
          <ErrorState kind={state.kind} retrying={state.retrying} onRetry={onRetry} />
        </WaveRow>
      ) : null}
      {state.status === "not_found" ? (
        <WaveRow wave={wave} index={0} className="grow">
          <EmptyState
            icon={Compass}
            title={copy.notFound.title}
            body={copy.notFound.body}
            action={{ title: copy.notFound.action, onPress: onSeeEvents }}
          />
          {state.followed !== null ? (
            <View className="px-4 pb-4">
              <FollowButton name={state.followed} following onToggleFollow={props.onToggleFollow} />
            </View>
          ) : null}
        </WaveRow>
      ) : null}
      {state.status === "ready" ? <Ready host={state.host} wave={wave} live={page.live} {...props} /> : null}
      {/* Outside the tabs nothing else keeps the end of the page off Android's bar. iOS insets the scroll itself. */}
      {Platform.OS === "android" ? <View style={{ height: bottom }} /> : null}
    </LitPage>
  );
}
