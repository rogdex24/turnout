import { type Edition, type EditionItem, editionTitle } from "@turnout/contract/editions";
import { colors, displayFaces } from "@turnout/design-tokens";
import { Compass, ShareNetwork } from "phosphor-react-native";
import { type ComponentRef, use, useRef } from "react";
import { Platform, useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { picks as copy } from "@/copy/picks";
import { formatEventDay } from "@/model/eventTime";
import { EventPageContext, Section } from "@/screens/event/page";
import { FeaturedCard } from "@/screens/home/EventCard";
import { useWave, type Wave, WaveRow } from "@/screens/home/wave";
import { LitPage, useLitPage } from "@/screens/LitPage";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { Mark } from "@/ui/fx/Mark";
import { ArrivalContext } from "@/ui/LitBadge";
import { OfflineBar } from "@/ui/OfflineBar";
import { IconButton } from "@/ui/primitives/IconButton";
import { Text } from "@/ui/primitives/Text";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { displayFaceStyle, fitDisplaySize } from "@/ui/textScale";

export type PicksState =
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean }
  | { status: "not_found" }
  /** Every pick has started or is gone. */
  | { status: "over" }
  /** `items` are the ones still to come. */
  | { status: "ready"; edition: Edition; items: EditionItem[] };

export interface PicksViewProps {
  state: PicksState;
  offline?: boolean;
  onBack: () => void;
  onOpenEvent: (eventId: string) => void;
  onSeeEvents: () => void;
  onShare: () => void;
  onRetry: () => void;
}

const NUMBER = displayFaces["display-numeral"].maxFontSize;
const nothing = () => undefined;

/** The number of a pick. It lands on the page as the pick arrives: large and leaning, then flat in its place. */
function PickNumber({ n, of }: { n: number; of: number }) {
  const still = useReducedMotion();
  const arrival = use(ArrivalContext);
  const land = useAnimatedStyle(() => {
    if (still || arrival === null) return {};
    // It falls in the second half, once the words beside it stand, and stops hard.
    const own = Math.max(0, Math.min(1, (arrival.get() - 0.35) / 0.3)) ** 2;
    return { opacity: Math.min(1, own * 3), transform: [{ scale: 2 - own }, { rotate: `${(1 - own) * -14}deg` }] };
  });
  return (
    // The label stands on a view that is never clear: VoiceOver skips one that is, and a number below the fold has not landed yet.
    <View style={{ minWidth: NUMBER * 0.7 }} accessible accessibilityLabel={copy.number(n, of)}>
      <Animated.View style={land}>
        <Text
          variant="body"
          tabular
          allowFontScaling={false}
          className="font-display font-extrabold text-on-photo"
          style={displayFaceStyle("display-numeral", NUMBER)}
        >
          {n}
        </Text>
      </Animated.View>
    </View>
  );
}

function Head({ edition, count, wave }: { edition: Edition; count: number; wave: Wave }) {
  const { width } = useWindowDimensions();
  const title = editionTitle(edition, count);
  const size = fitDisplaySize(title, width - 32, "display-poster", 3);
  return (
    <View className="gap-2 px-4 pt-1">
      <WaveRow wave={wave} index={0}>
        <Text
          variant="display"
          allowFontScaling={false}
          className="font-display font-black uppercase text-on-photo"
          style={displayFaceStyle("display-poster", size)}
          accessibilityRole="header"
        >
          {title}
        </Text>
      </WaveRow>
      <WaveRow wave={wave} index={1}>
        <Text variant="meta" tabular className="text-stage-muted">
          {`${copy.dates(formatEventDay(edition.first_day), formatEventDay(edition.last_day))}. ${copy.byHand}`}
        </Text>
      </WaveRow>
      {edition.intro ? (
        <WaveRow wave={wave} index={2} className="pt-1">
          <Text variant="body">{edition.intro}</Text>
        </WaveRow>
      ) : null}
    </View>
  );
}

/** An edition: its title, then each pick with its line over the event's own ticket, then the end. */
export function PicksView({ state, offline = false, onBack, onOpenEvent, onSeeEvents, onShare, onRetry }: PicksViewProps) {
  const page = useLitPage();
  const { bottom } = useSafeAreaInsets();
  const wave = useWave({ on: state.status, settled: page.settled, ready: state.status !== "loading", delay: 0 });
  const content = useRef<ComponentRef<typeof View>>(null);
  const ended = useSharedValue(false);
  const share =
    state.status === "ready" ? (
      <IconButton icon={ShareNetwork} label={copy.share} onPress={onShare} floating testID="picks-share" />
    ) : undefined;
  const gone = state.status === "ready" ? state.edition.picked - state.items.length : 0;
  const words = state.status === "over" ? copy.over : state.status === "not_found" ? copy.notFound : null;
  return (
    <LitPage
      page={{
        ...page,
        onScroll: (event) => {
          page.onScroll(event);
          const { contentOffset, layoutMeasurement, contentSize } = event.nativeEvent;
          ended.set(contentOffset.y + layoutMeasurement.height >= contentSize.height - 1);
        },
      }}
      x={0.2}
      bar={
        <>
          <BackBar onBack={onBack} trailing={share} />
          <OfflineBar offline={offline} />
        </>
      }
      testID="picks-screen"
    >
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
      {words ? (
        <WaveRow wave={wave} index={0} className="grow">
          <EmptyState icon={Compass} title={words.title} body={words.body} action={{ title: words.action, onPress: onSeeEvents }} />
        </WaveRow>
      ) : null}
      {state.status === "ready" ? (
        <EventPageContext value={{ scroll: page.scroll, ended, content, wash: nothing }}>
          <View ref={content} className="gap-9" collapsable={false}>
            <Head edition={state.edition} count={state.items.length} wave={wave} />
            {state.items.map(({ event, line }, index) => (
              <Section key={event.id} className="gap-4" testID={`pick-${event.id}`}>
                <View className="flex-row gap-3 px-4">
                  <PickNumber n={index + 1} of={state.items.length} />
                  <Text variant="title-large" className="flex-1">
                    {line}
                  </Text>
                </View>
                <FeaturedCard event={event} dated from="picks" onPress={onOpenEvent} />
              </Section>
            ))}
            <View className="items-center gap-2 px-6 pb-4 pt-2">
              {gone > 0 ? (
                <Text variant="meta" className="pb-3 text-center text-muted">
                  {copy.gone(gone, state.edition.picked)}
                </Text>
              ) : null}
              <Mark size={36} color={colors.dark.muted} />
              <Text variant="body" className="text-center">
                {copy.end}
              </Text>
            </View>
          </View>
        </EventPageContext>
      ) : null}
      {/* Outside the tabs nothing else keeps the end of the page off Android's bar. iOS insets the scroll itself. */}
      {Platform.OS === "android" ? <View style={{ height: bottom }} /> : null}
    </LitPage>
  );
}
