import { FlashList } from "@shopify/flash-list";
import { sizes, spacing } from "@turnout/design-tokens";
import { useIsFocused } from "expo-router";
import { CalendarBlank, MapPin } from "phosphor-react-native";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useReducedMotion, useSharedValue } from "react-native-reanimated";
import { home } from "@/copy/home";
import type { ListItem } from "@/model/eventList";
import { formatEventDay } from "@/model/eventTime";
import { clearFilters, type HomeFilters, isNarrowed } from "@/model/homeFilters";
import { openingMs } from "@/screens/boot/Opening";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { BlurHeadline } from "@/ui/fx/BlurHeadline";
import { Mark } from "@/ui/fx/Mark";
import { useSettled } from "@/ui/fx/useSettled";
import { OfflineBar } from "@/ui/OfflineBar";
import { Icon } from "@/ui/primitives/Icon";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { AreaPills, type AreaPillsProps } from "./AreaPills";
import { EventTile, FeaturedCard } from "./EventCard";
import { TagChips, WindowToggle } from "./FilterChips";
import { homeLightX } from "./homeLight";
import { LIGHT_GONE, TabFade, TopEdge, TopLight } from "./TopLight";
import { useWave, WaveRow } from "./wave";

export type HomeList =
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean }
  /** `standIn`: these are the last filters' events, up while the new ones load. */
  | { status: "ready"; items: ListItem[]; standIn?: boolean };

export interface HomeViewProps {
  list: HomeList;
  areas: AreaPillsProps["areas"];
  filters: HomeFilters;
  onChangeFilters: (filters: HomeFilters) => void;
  /** The phone has no connection: the list shown is the one saved on the phone. */
  offline: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onEndReached: () => void;
  /** The next page: idle, being fetched, or failed. */
  more: "idle" | "loading" | "failed";
  onRetryMore: () => void;
  onRetry: () => void;
  onOpenEvent: (eventId: string) => void;
}

function dayTitle(item: Extract<ListItem, { kind: "day" }>): string {
  return item.relative === "today" ? home.days.today : item.relative === "tomorrow" ? home.days.tomorrow : formatEventDay(item.date);
}

function dayMeta(item: Extract<ListItem, { kind: "day" }>): string {
  const count = home.days.events(item.count);
  return item.relative === null ? count : `${formatEventDay(item.date)}, ${count}`;
}

/** Nothing to show: a way out of the filters first, then from the weekend to everything upcoming. */
function Empty({ filters, onChangeFilters }: Pick<HomeViewProps, "filters" | "onChangeFilters"> & {}) {
  if (isNarrowed(filters)) {
    return (
      <EmptyState
        icon={CalendarBlank}
        title={home.empty.title}
        body={home.empty.narrowedBody}
        action={{ title: home.empty.clear, onPress: () => onChangeFilters(clearFilters(filters)) }}
      />
    );
  }
  if (filters.window === "weekend") {
    return (
      <EmptyState
        icon={CalendarBlank}
        title={home.empty.title}
        body={home.empty.weekendBody}
        action={{ title: home.empty.upcoming, onPress: () => onChangeFilters({ ...filters, window: "upcoming" }) }}
      />
    );
  }
  return <EmptyState icon={CalendarBlank} title={home.empty.title} body={home.empty.body} />;
}

/** The header comes in line by line, and the rows follow it this much later. */
const ROWS_AFTER_MS = 380;

/** The Events tab: the light, the mark and wordmark, the weekend or upcoming switch, area pills, tag chips and the list by day. */
export function HomeView(props: HomeViewProps) {
  const { list, areas, filters, onChangeFilters } = props;
  const focused = useIsFocused();
  const settled = useSettled(!useReducedMotion());
  const scroll = useSharedValue(0);
  const [atTop, setAtTop] = useState(true);
  const live = focused && atTop && settled;

  const items = list.status === "ready" ? list.items : [];
  const shown = list.status === "ready" ? JSON.stringify(filters) : list.status;
  const head = useWave({ on: "header", settled, delay: openingMs() });
  const rows = useWave({
    on: shown,
    standIn: list.status === "ready" && list.standIn === true,
    settled,
    ready: list.status !== "loading",
    delay: openingMs() + ROWS_AFTER_MS,
  });

  const header = (
    <View>
      <WaveRow wave={head} index={0} className="flex-row items-center justify-between px-4">
        <View className="-ml-1.5 flex-row items-center gap-1.5" style={{ minHeight: sizes.hitMin + spacing[2] }}>
          <Mark size={46} arrive ready={settled} delay={openingMs() + 160} />
          <Text variant="display" className="font-display font-black uppercase" accessibilityRole="header">
            {home.wordmark}
          </Text>
        </View>
        <View
          className="shrink flex-row items-center gap-1 rounded-pill bg-stage/55 py-1 pl-2 pr-3"
          accessible
          accessibilityLabel={home.city}
        >
          <Icon icon={MapPin} size="sm" weight="fill" />
          <Text variant="control">{home.city}</Text>
        </View>
      </WaveRow>
      <WaveRow wave={head} index={1} className="px-4 pt-2">
        <BlurHeadline key={String(settled)} lines={[home.title]} maxSize={64} delay={openingMs() + 120} />
      </WaveRow>
      <View className="gap-2.5 pt-3">
        <WaveRow wave={head} index={2}>
          <WindowToggle filters={filters} onChange={onChangeFilters} />
        </WaveRow>
        <WaveRow wave={head} index={3}>
          <AreaPills areas={areas} selected={filters.area} onSelect={(area) => onChangeFilters({ ...filters, area })} />
        </WaveRow>
        <WaveRow wave={head} index={4}>
          <TagChips filters={filters} onChange={onChangeFilters} />
        </WaveRow>
      </View>
    </View>
  );

  // The row that was in each place before this list, so one that is in both stays where it is.
  const [lists, setLists] = useState<{ on: string; keys: string[]; before: string[] }>({ on: shown, keys: [], before: [] });
  if (lists.on !== shown && list.status === "ready" && !list.standIn) {
    setLists({ on: shown, keys: items.map((item) => item.key), before: lists.keys });
  }

  const row = (item: ListItem) => {
    if (item.kind === "day") {
      return (
        // At the largest text sizes the title and the date do not fit on one line, so the date wraps under the title.
        <View className="flex-row flex-wrap items-baseline justify-between gap-x-3 px-4 pb-3 pt-5" testID="home-day">
          <Text variant="title-large" accessibilityRole="header">
            {dayTitle(item)}
          </Text>
          <Text variant="meta" tabular className="text-muted">
            {dayMeta(item)}
          </Text>
        </View>
      );
    }
    if (item.kind === "featured") return <FeaturedCard event={item.event} onPress={props.onOpenEvent} live={live} />;
    const [one, two] = item.events;
    return (
      <View className="flex-row gap-3 px-4 pb-4">
        <EventTile event={one} onPress={props.onOpenEvent} />
        {two ? <EventTile event={two} onPress={props.onOpenEvent} /> : null}
      </View>
    );
  };

  return (
    <View className="flex-1 bg-bg" testID="home">
      <TopLight x={homeLightX(filters)} up={settled} on={live} scroll={scroll} />
      <SafeAreaView className="flex-1" edges={["top"]}>
        <OfflineBar offline={props.offline} />
        <View className="flex-1">
          <FlashList<ListItem>
            data={items}
            contentInsetAdjustmentBehavior="automatic"
            // The error sits in the middle of the room under the header. The empty state sits right under it.
            contentContainerStyle={list.status === "error" ? { flexGrow: 1 } : undefined}
            // FlashList keeps the first visible row in place when the data changes, which made a new area's list jump down. This feed only
            // grows at the bottom, so it does not need that.
            maintainVisibleContentPosition={{ disabled: true }}
            keyExtractor={(item) => item.key}
            getItemType={(item) => (item.kind === "tiles" && item.events.length === 1 ? "wide" : item.kind)}
            ListHeaderComponent={header}
            onScroll={({ nativeEvent }) => {
              scroll.set(nativeEvent.contentOffset.y);
              setAtTop(nativeEvent.contentOffset.y < LIGHT_GONE);
            }}
            refreshing={props.refreshing}
            onRefresh={props.onRefresh}
            onEndReached={props.onEndReached}
            onEndReachedThreshold={0.6}
            renderItem={({ item, index }) => (
              <WaveRow wave={rows} index={index} kept={lists.before[index] === item.key}>
                {row(item)}
              </WaveRow>
            )}
            // One list for every state, so the header stays mounted and its rows of chips keep their place.
            ListEmptyComponent={
              list.status === "loading" ? (
                <WaveRow wave={head} index={5} className="grow">
                  <View testID="home-loading">
                    <SkeletonRow card />
                    <SkeletonRow tiles />
                  </View>
                </WaveRow>
              ) : (
                <WaveRow wave={rows} index={0} still={list.status === "error"} className="grow">
                  {list.status === "ready" ? (
                    <Empty filters={filters} onChangeFilters={onChangeFilters} />
                  ) : (
                    <ErrorState kind={list.kind} onRetry={props.onRetry} retrying={list.retrying} />
                  )}
                </WaveRow>
              )
            }
            ListFooterComponent={
              props.more === "loading" ? (
                <View className="items-center py-4" accessible accessibilityLabel={home.more.loading}>
                  <ActivityIndicator />
                </View>
              ) : props.more === "failed" ? (
                <View className="items-center pb-4">
                  <Text variant="meta" className="text-muted">
                    {home.more.failed}
                  </Text>
                  <TextButton title={home.more.retry} onPress={props.onRetryMore} />
                </View>
              ) : null
            }
          />
          <TopEdge scroll={scroll} />
        </View>
      </SafeAreaView>
      <TabFade />
    </View>
  );
}
