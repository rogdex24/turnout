import { FlashList } from "@shopify/flash-list";
import type { PassportStamp } from "@turnout/contract/app/reviews";
import { Stamp } from "phosphor-react-native";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { passport as copy } from "@/copy/passport";
import { areaLabel } from "@/model/eventList";
import { passportCounts, stampDate, stampDay, stampRows } from "@/model/passport";
import { useWave, WaveRow } from "@/screens/home/wave";
import { LitPage, LitTitle, useLitPage } from "@/screens/LitPage";
import { BackBar } from "@/ui/BackBar";
import { cn } from "@/ui/cn";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { EveningStamp } from "@/ui/EveningStamp";
import { OfflineBar } from "@/ui/OfflineBar";
import { Press } from "@/ui/primitives/press";
import { Text } from "@/ui/primitives/Text";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { isLargeText, useFontScale } from "@/ui/textScale";

export type PassportState =
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean }
  /** Newest first. */
  | { status: "ready"; stamps: PassportStamp[] };

export interface PassportViewProps {
  state: PassportState;
  offline?: boolean;
  onBack: () => void;
  onOpenStamp: (stamp: PassportStamp) => void;
  onSeeEvents: () => void;
  onRetry: () => void;
}

/** From this many on, one line says how many and how different they were. */
const SUMMED_FROM = 3;
const NONE: PassportStamp[] = [];

/** The passport: the evenings a person said they went to, as stamps, two to a row. The newest is in the light and the rest are ink. */
export function PassportView({ state, offline = false, onBack, onOpenStamp, onSeeEvents, onRetry }: PassportViewProps) {
  const page = useLitPage();
  const { bottom } = useSafeAreaInsets();
  const across = isLargeText(useFontScale()) ? 1 : 2;
  const wave = useWave({ on: state.status, settled: page.settled, ready: state.status !== "loading", delay: 0 });
  const stamps = state.status === "ready" ? state.stamps : NONE;
  return (
    <LitPage
      page={page}
      x={0.5}
      list
      bar={
        <>
          <BackBar onBack={onBack} />
          <OfflineBar offline={offline} />
        </>
      }
      testID="passport-screen"
    >
      <FlashList<PassportStamp[]>
        data={stampRows(stamps, across)}
        keyExtractor={(row) => row.map((stamp) => stamp.eventId).join()}
        getItemType={(row) => row.length}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: bottom + 24 }}
        maintainVisibleContentPosition={{ disabled: true }}
        onScroll={page.onScroll}
        ListHeaderComponent={
          <View className="gap-2 pb-7">
            <LitTitle page={page} title={copy.title} />
            {stamps.length >= SUMMED_FROM ? (
              <Text variant="body" className="px-4 text-stage-muted">
                {copy.summary(passportCounts(stamps))}
              </Text>
            ) : null}
          </View>
        }
        renderItem={({ item: row, index }) => (
          // One alone in its row stands in the middle, so no place looks empty.
          <WaveRow wave={wave} index={index} className="flex-row justify-center px-2 pb-8">
            {row.map((stamp) => (
              <Tile key={stamp.eventId} stamp={stamp} newest={stamp === stamps[0]} wide={across === 1} onPress={() => onOpenStamp(stamp)} />
            ))}
          </WaveRow>
        )}
        ListFooterComponent={
          stamps.length > 0 ? (
            <Text variant="meta" className="px-4 pt-2 text-center text-muted">
              {copy.foot}
            </Text>
          ) : null
        }
        ListEmptyComponent={
          state.status === "loading" ? (
            <View accessibilityLabel={copy.loading} testID="passport-loading">
              <SkeletonRow card />
              <SkeletonRow card />
            </View>
          ) : state.status === "error" ? (
            <WaveRow wave={wave} index={0} still className="grow">
              <ErrorState kind={state.kind} retrying={state.retrying} onRetry={onRetry} />
            </WaveRow>
          ) : (
            <WaveRow wave={wave} index={0} className="grow">
              <EmptyState
                icon={Stamp}
                title={copy.empty.title}
                body={copy.empty.body}
                action={{ title: copy.empty.action, onPress: onSeeEvents }}
              />
            </WaveRow>
          )
        }
      />
    </LitPage>
  );
}

function Tile({ stamp, newest, wide, onPress }: { stamp: PassportStamp; newest: boolean; wide: boolean; onPress: () => void }) {
  return (
    <Press
      effect="dim"
      accessibilityRole="button"
      accessibilityLabel={[stamp.title, stampDate(stamp), areaLabel(stamp.area)].filter(Boolean).join(", ")}
      className={cn("items-center gap-3 px-2", wide ? "w-full" : "w-1/2")}
      onPress={onPress}
      // No id in it: a tap is counted by this name, and which evening it was is nobody's business.
      testID="passport-stamp"
    >
      <EveningStamp fresh={false} lit={newest} eventId={stamp.eventId} category={stamp.category} area={stamp.area} day={stampDay(stamp)} />
      <Text variant="control" className="text-center" numberOfLines={wide ? undefined : 2}>
        {stamp.title}
      </Text>
    </Press>
  );
}
