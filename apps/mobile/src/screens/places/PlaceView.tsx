import type { Point } from "@turnout/contract/geo";
import { nearestStation } from "@turnout/contract/gettingHome";
import { OSM_CREDIT, PLACE_HOURS_NOTE, PLACE_PHOTO_CHANGES, type Place, type PlaceDetail } from "@turnout/contract/places";
import { useIsFocused } from "expo-router";
import {
  ArrowSquareOut,
  CaretLeft,
  Compass,
  Info,
  NavigationArrow,
  type Icon as PhosphorIcon,
  ShareNetwork,
  Signpost,
  User,
} from "phosphor-react-native";
import { type ReactNode, useState } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { common } from "@/copy/common";
import { event as eventCopy } from "@/copy/event";
import { places as copy } from "@/copy/places";
import { tileRows } from "@/model/eventList";
import { safeWebUrl } from "@/model/externalLink";
import { placeKindLine } from "@/model/places";
import { Hero, PageLight, TopBar, usePageScroll } from "@/screens/event/EventHero";
import { MetroTimings, StationRow } from "@/screens/event/GettingHome";
import { EventPageContext, Section } from "@/screens/event/page";
import { EventTileRow } from "@/screens/home/EventCard";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { LitBadge } from "@/ui/LitBadge";
import { LitCard } from "@/ui/LitCard";
import { FadeIn, Waiting } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { IconButton } from "@/ui/primitives/IconButton";
import { Press } from "@/ui/primitives/press";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";

type Pending = { status: "loading" } | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean };

export type PlaceState =
  | Pending
  | { status: "not_found" }
  | { status: "ready"; place: PlaceDetail }
  /** The phone has the place from the list, so the top of the page is drawn while the rest is read. */
  | { status: "listed"; place: Place; read: Pending };

export interface PlaceViewProps {
  state: PlaceState;
  onBack: () => void;
  onRetry: () => void;
  onSeePlaces: () => void;
  onShare: () => void;
  onDirections: (point: Point, name: string) => void;
  /** Opens a web address in the browser tab over the app. */
  onOpenLink: (url: string) => void;
  onOpenEvent: (eventId: string) => void;
}

function Titled({ icon, title, lit = false, testID, children }: TitledProps) {
  return (
    <Section testID={testID}>
      <LitCard on={lit} className="gap-3.5 p-4">
        <View className="flex-row items-center gap-3">
          <LitBadge icon={icon} />
          <Text variant="title" className="shrink" accessibilityRole="header">
            {title}
          </Text>
        </View>
        {children}
      </LitCard>
    </Section>
  );
}

interface TitledProps {
  icon: PhosphorIcon;
  title: string;
  /** The one thing to know before leaving: a low light comes up behind it. */
  lit?: boolean;
  testID: string;
  children: ReactNode;
}

/** A link in the small print, with room for a thumb. */
function CreditLink({ title, label, url, onOpenLink }: { title: string; label: string; url: string; onOpenLink: (url: string) => void }) {
  const safe = safeWebUrl(url);
  if (!safe) {
    return (
      <Text variant="meta" className="text-muted">
        {title}
      </Text>
    );
  }
  return (
    <Press
      effect="dim"
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => onOpenLink(safe)}
      className="min-h-12 min-w-12 justify-center"
    >
      <Text variant="meta" className="underline">
        {title}
      </Text>
    </Press>
  );
}

/** What the photo's licence asks for, and OpenStreetMap's when the point is theirs. */
function Credit({ place, onOpenLink }: { place: PlaceDetail; onOpenLink: (url: string) => void }) {
  const { author, licence, licence_url, source_url } = place.photo;
  return (
    <Section testID="place-credit">
      <Text variant="meta" className="text-muted">
        {`${copy.photoBy(author)}. ${PLACE_PHOTO_CHANGES}.`}
      </Text>
      <View className="flex-row flex-wrap items-center gap-x-5">
        <CreditLink title={licence} label={copy.licenceLabel(licence)} url={licence_url} onOpenLink={onOpenLink} />
        <CreditLink title={copy.source} label={copy.sourceLabel} url={source_url} onOpenLink={onOpenLink} />
      </View>
      {place.point_source === "osm" ? (
        <CreditLink title={OSM_CREDIT.text} label={copy.osmLabel} url={OSM_CREDIT.url} onOpenLink={onOpenLink} />
      ) : null}
    </Section>
  );
}

function Details({ place, onDirections, onOpenLink, onOpenEvent }: { place: PlaceDetail } & PlaceActions) {
  const station = nearestStation(place);
  const official = safeWebUrl(place.official_url);
  return (
    <>
      <View className="gap-4 px-4">
        <Titled icon={User} title={copy.alone} testID="place-alone">
          <Text variant="body">{place.alone}</Text>
        </Titled>
        {place.heads_up ? (
          <Titled icon={Info} title={copy.headsUp} lit testID="place-heads-up">
            <Text variant="body">{place.heads_up}</Text>
          </Titled>
        ) : null}
        <Titled icon={Signpost} title={copy.gettingThere} testID="place-getting-there">
          {station ? (
            <>
              <StationRow station={station} />
              <MetroTimings onOpenLink={onOpenLink} />
            </>
          ) : null}
          <Button
            variant="secondary"
            icon={NavigationArrow}
            title={eventCopy.directions}
            accessibilityLabel={eventCopy.directionsLabel(place.name)}
            onPress={() => onDirections(place, place.name)}
            testID="place-directions"
          />
        </Titled>
        <Section className="gap-3">
          {official ? (
            <Button
              variant="secondary"
              icon={ArrowSquareOut}
              title={copy.official}
              accessibilityLabel={copy.officialLabel(place.name)}
              onPress={() => onOpenLink(official)}
              testID="place-official"
            />
          ) : null}
          <Text variant="meta" className="text-muted">
            {PLACE_HOURS_NOTE}
          </Text>
        </Section>
      </View>
      {place.nearby.length > 0 ? (
        <Section testID="place-nearby">
          <Text variant="title-large" accessibilityRole="header" className="px-4 pb-3 pt-4">
            {copy.nearby}
          </Text>
          {tileRows(place.nearby).map((row) => (
            <EventTileRow key={row.key} events={row.events} dated from="place" onPress={onOpenEvent} />
          ))}
        </Section>
      ) : null}
      <View className="px-4">
        <Credit place={place} onOpenLink={onOpenLink} />
      </View>
    </>
  );
}

type PlaceActions = Pick<PlaceViewProps, "onDirections" | "onOpenLink" | "onOpenEvent">;

const nothing = () => undefined;

/** `bare`: the page opened with nothing to draw, so its top fades in. Never the buttons over it: glass does not draw inside a fade. */
function PlacePage({ state, bare, ...props }: PlaceViewProps & { state: Extract<PlaceState, { place: Place }>; bare: boolean }) {
  const { bottom } = useSafeAreaInsets();
  const { scroll, ended, content, onScroll, atTop } = usePageScroll();
  const focused = useIsFocused();
  const { place } = state;
  const Top = bare ? FadeIn : View;
  return (
    <EventPageContext value={{ scroll, ended, content, wash: nothing }}>
      <PageLight on={focused && atTop} scroll={scroll} />
      <TopBar
        title={place.name}
        scroll={scroll}
        left={<IconButton icon={CaretLeft} label={common.back} onPress={props.onBack} onPhoto testID="back" />}
        right={<IconButton icon={ShareNetwork} label={copy.share} onPress={props.onShare} onPhoto testID="share-place" />}
      />
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} testID="place-scroll">
        <View ref={content} collapsable={false} className="gap-4 pb-6">
          <Top>
            <Hero
              poster={{ title: place.name, category: "other", subLine: placeKindLine(place), imageUrl: place.photo.url, cover: true }}
              scroll={scroll}
            />
          </Top>
          <Section className="px-4 py-2">
            <Text variant="title-large">{place.line}</Text>
          </Section>
          {state.status === "ready" ? (
            <Details place={state.place} {...props} />
          ) : state.read.status === "error" ? (
            <FadeIn>
              <ErrorState kind={state.read.kind} retrying={state.read.retrying} onRetry={props.onRetry} />
            </FadeIn>
          ) : (
            <LoadingLines />
          )}
          <View style={{ height: bottom }} />
        </View>
      </Animated.ScrollView>
    </EventPageContext>
  );
}

function LoadingLines({ stage = false }: { stage?: boolean }) {
  return (
    <View accessible accessibilityLabel={copy.loadingOne} accessibilityState={{ busy: true }} testID="place-loading">
      <Waiting className="gap-3 px-4">
        {stage ? <View className="h-72 rounded-card bg-skeleton" /> : null}
        <View className="h-4 w-3/4 rounded-pill bg-skeleton" />
        <View className="h-3 w-1/2 rounded-pill bg-skeleton" />
      </Waiting>
    </View>
  );
}

/** A place's page: its photo as the stage, the line, what a person can do there on their own, how to get there, what is on near it, and the credit. */
export function PlaceView(props: PlaceViewProps) {
  const { state } = props;
  const [bare] = useState(state.status === "loading");
  if (state.status === "ready" || state.status === "listed") {
    return (
      <View className="flex-1 bg-bg" testID="place">
        <PlacePage {...props} state={state} bare={bare} />
      </View>
    );
  }
  const { notFound } = copy;
  return (
    <SafeAreaView className="flex-1 bg-bg" testID="place">
      <BackBar onBack={props.onBack} />
      {state.status === "loading" ? (
        <LoadingLines stage />
      ) : (
        <FadeIn className="flex-1">
          {state.status === "not_found" ? (
            <EmptyState
              icon={Compass}
              title={notFound.title}
              body={notFound.body}
              action={{ title: notFound.action, onPress: props.onSeePlaces }}
            />
          ) : (
            <ErrorState kind={state.kind} retrying={state.retrying} onRetry={props.onRetry} />
          )}
        </FadeIn>
      )}
    </SafeAreaView>
  );
}
