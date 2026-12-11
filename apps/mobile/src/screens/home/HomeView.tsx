import { FlashList } from "@shopify/flash-list";
import { sizes, spacing } from "@turnout/design-tokens";
import { CalendarBlank, MapPin } from "phosphor-react-native";
import { ActivityIndicator, View } from "react-native";
import { home } from "@/copy/home";
import type { ListItem } from "@/model/eventList";
import { formatEventDay } from "@/model/eventTime";
import { clearFilters, type HomeFilters, isNarrowed } from "@/model/homeFilters";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { OfflineBar } from "@/ui/OfflineBar";
import { Icon } from "@/ui/primitives/Icon";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { AreaPills, type AreaPillsProps } from "./AreaPills";
import { EventTile, FeaturedCard } from "./EventCard";
import { TagChips, WindowToggle } from "./FilterChips";

export type HomeList =
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]> }
  | { status: "ready"; items: ListItem[] };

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
function Empty({ filters, onChangeFilters }: Pick<HomeViewProps, "filters" | "onChangeFilters">) {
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

/** The Events tab: wordmark, the weekend or upcoming toggle, area pills, tag chips and the list by day. */
export function HomeView(props: HomeViewProps) {
  const { list, areas, filters, onChangeFilters } = props;

  const header = (
    <View>
      <View className="flex-row items-center justify-between px-4" style={{ minHeight: sizes.hitMin + spacing[2] }}>
        <Text variant="display" className="font-display font-black uppercase" accessibilityRole="header">
          {home.wordmark}
        </Text>
        <View className="shrink flex-row items-center gap-1.5" accessible accessibilityLabel={home.city}>
          <Icon icon={MapPin} size="sm" tone="muted" weight="fill" />
          <Text variant="control">{home.city}</Text>
        </View>
      </View>
      <Text variant="display" className="px-4 pt-2" accessibilityRole="header">
        {home.title}
      </Text>
      <View className="gap-2 pt-3">
        <WindowToggle filters={filters} onChange={onChangeFilters} />
        <AreaPills areas={areas} selected={filters.area} onSelect={(area) => onChangeFilters({ ...filters, area })} />
        <TagChips filters={filters} onChange={onChangeFilters} />
      </View>
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-bg" edges={["top"]} testID="home">
      {props.offline ? <OfflineBar /> : null}
      {list.status === "ready" ? (
        <FlashList<ListItem>
          data={list.items}
          contentInsetAdjustmentBehavior="automatic"
          // FlashList keeps the first visible row in place when the data changes, which made a new area's list jump down. This feed only
          // grows at the bottom, so it does not need that.
          maintainVisibleContentPosition={{ disabled: true }}
          keyExtractor={(item) => item.key}
          getItemType={(item) => item.kind}
          ListHeaderComponent={header}
          refreshing={props.refreshing}
          onRefresh={props.onRefresh}
          onEndReached={props.onEndReached}
          onEndReachedThreshold={0.6}
          renderItem={({ item }) => {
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
            if (item.kind === "featured") return <FeaturedCard event={item.event} onPress={props.onOpenEvent} />;
            const [first, second] = item.events;
            return (
              <View className="flex-row gap-3 px-4 pb-4">
                <EventTile event={first} onPress={props.onOpenEvent} />
                {second ? <EventTile event={second} onPress={props.onOpenEvent} /> : <View className="flex-1" />}
              </View>
            );
          }}
          ListEmptyComponent={<Empty filters={filters} onChangeFilters={onChangeFilters} />}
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
      ) : (
        <View className="flex-1">
          {header}
          {list.status === "loading" ? (
            <View testID="home-loading">
              <SkeletonRow card />
              <SkeletonRow />
              <SkeletonRow />
            </View>
          ) : (
            <ErrorState kind={list.kind} onRetry={props.onRetry} />
          )}
        </View>
      )}
    </SafeAreaView>
  );
}
