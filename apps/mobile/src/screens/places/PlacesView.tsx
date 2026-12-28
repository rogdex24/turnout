import { FlashList } from "@shopify/flash-list";
import type { Place } from "@turnout/contract/places";
import { Compass } from "phosphor-react-native";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { places as copy } from "@/copy/places";
import { useWave, WaveRow } from "@/screens/home/wave";
import { LitPage, LitTitle, useLitPage } from "@/screens/LitPage";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { OfflineBar } from "@/ui/OfflineBar";
import { Text } from "@/ui/primitives/Text";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { PlaceCard } from "./PlaceCard";

export type PlacesState =
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean }
  /** In the order to show them. */
  | { status: "ready"; places: Place[] };

export interface PlacesViewProps {
  state: PlacesState;
  distance: (place: Place) => string | null;
  offline?: boolean;
  onBack: () => void;
  onOpenPlace: (slug: string) => void;
  onSeeEvents: () => void;
  onRetry: () => void;
}

const NONE: Place[] = [];

/** The places: the title, then one large card for each. */
export function PlacesView({ state, distance, offline = false, onBack, onOpenPlace, onSeeEvents, onRetry }: PlacesViewProps) {
  const page = useLitPage();
  const { bottom } = useSafeAreaInsets();
  const wave = useWave({ on: state.status, settled: page.settled, ready: state.status !== "loading", delay: 0 });
  const { empty } = copy;
  return (
    <LitPage
      page={page}
      x={0.3}
      list
      bar={
        <>
          <BackBar onBack={onBack} />
          <OfflineBar offline={offline} />
        </>
      }
      testID="places-screen"
    >
      <FlashList<Place>
        data={state.status === "ready" ? state.places : NONE}
        keyExtractor={(place) => place.slug}
        getItemType={() => "place"}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: bottom + 24 }}
        maintainVisibleContentPosition={{ disabled: true }}
        onScroll={page.onScroll}
        ListHeaderComponent={
          <View className="gap-2 pb-5">
            <LitTitle page={page} title={copy.title} />
            {state.status === "error" ? null : (
              <Text variant="body" className="px-4 text-stage-muted">
                {copy.intro}
              </Text>
            )}
          </View>
        }
        renderItem={({ item, index }) => (
          <WaveRow wave={wave} index={index}>
            <PlaceCard place={item} distance={distance(item)} onPress={onOpenPlace} />
          </WaveRow>
        )}
        ListEmptyComponent={
          state.status === "loading" ? (
            <View accessibilityLabel={copy.loading} testID="places-loading">
              <SkeletonRow card />
              <SkeletonRow card />
            </View>
          ) : state.status === "error" ? (
            <WaveRow wave={wave} index={0} still className="grow">
              <ErrorState kind={state.kind} retrying={state.retrying} onRetry={onRetry} />
            </WaveRow>
          ) : (
            <WaveRow wave={wave} index={0} className="grow">
              <EmptyState icon={Compass} title={empty.title} body={empty.body} action={{ title: empty.action, onPress: onSeeEvents }} />
            </WaveRow>
          )
        }
      />
    </LitPage>
  );
}
