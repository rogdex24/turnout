import { FlashList } from "@shopify/flash-list";
import type { ApiEvent } from "@turnout/contract/events";
import { sizes, spacing } from "@turnout/design-tokens";
import { CalendarBlank, MagnifyingGlass, MapPin, MapPinLine } from "phosphor-react-native";
import { ActivityIndicator, Pressable, View } from "react-native";
import { home } from "@/copy/home";
import { search } from "@/copy/search";
import { kmTo } from "@/model/distance";
import type { ListItem } from "@/model/eventList";
import { formatEventDay } from "@/model/eventTime";
import { type HomeFilters, isNarrowed, NEAR_RADIUS_KM } from "@/model/homeFilters";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { OfflineBar } from "@/ui/OfflineBar";
import { Icon } from "@/ui/primitives/Icon";
import { Note } from "@/ui/primitives/Note";
import { dimOnPress } from "@/ui/primitives/press";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { AreaPills, type AreaPillsProps } from "./AreaPills";
import { EventTileRow, FeaturedCard } from "./EventCard";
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
  /** "Clear filters". It ends Near me, one the phone is still looking for too. */
  onClear: () => void;
  /** An area, or null for all of them. It ends Near me. */
  onArea: (slug: string | null) => void;
  /** What came of the last tap on Near me: the phone is still looking, or why it could not say where it is. */
  near: "idle" | "finding" | "off" | "not_found";
  onNear: () => void;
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
  onSearch: () => void;
}

function dayTitle(item: Extract<ListItem, { kind: "day" }>): string {
  return item.relative === "today" ? home.days.today : item.relative === "tomorrow" ? home.days.tomorrow : formatEventDay(item.date);
}

function dayMeta(item: Extract<ListItem, { kind: "day" }>): string {
  const count = home.days.events(item.count);
  return item.relative === null ? count : `${formatEventDay(item.date)}, ${count}`;
}

/** Nothing to show: a way out of the filters first, then from the weekend to everything upcoming. */
function Empty({ filters, onChangeFilters, onClear }: Pick<HomeViewProps, "filters" | "onChangeFilters" | "onClear">) {
  if (isNarrowed(filters)) {
    return (
      <EmptyState
        icon={CalendarBlank}
        title={home.empty.title}
        body={filters.near === null ? home.empty.narrowedBody : home.empty.nearBody(NEAR_RADIUS_KM)}
        action={{ title: home.empty.clear, onPress: onClear }}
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

/** It has the look of a text field and opens the search screen, where the field is. */
function SearchButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={search.open}
      onPress={onPress}
      className="mx-4 flex-row items-center gap-3 rounded-field border border-outline bg-surface px-4 py-2"
      style={(state) => [{ minHeight: sizes.field }, dimOnPress(state)]}
      testID="home-search"
    >
      <Icon icon={MagnifyingGlass} size="sm" tone="muted" />
      <Text variant="body" className="flex-1 text-muted">
        {search.open}
      </Text>
    </Pressable>
  );
}

/** The Events tab: wordmark, search, the weekend or upcoming toggle, Near me and the area pills, tag chips and the list by day. */
export function HomeView(props: HomeViewProps) {
  const { list, areas, filters, onChangeFilters, near } = props;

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
        <SearchButton onPress={props.onSearch} />
        <WindowToggle filters={filters} onChange={onChangeFilters} />
        <AreaPills
          areas={areas}
          selected={filters.area}
          onSelect={props.onArea}
          near={filters.near !== null}
          finding={near === "finding"}
          onNear={props.onNear}
        />
        {near === "off" || near === "not_found" ? (
          <Note icon={MapPinLine} live className="mx-4">
            {home.near[near]}
          </Note>
        ) : null}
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
            const distance = (event: ApiEvent) => kmTo(filters.near?.exact ? filters.near : null, event.venue);
            if (item.kind === "featured")
              return <FeaturedCard event={item.event} distance={distance(item.event)} onPress={props.onOpenEvent} />;
            return <EventTileRow events={item.events} distance={distance} onPress={props.onOpenEvent} />;
          }}
          ListEmptyComponent={<Empty filters={filters} onChangeFilters={onChangeFilters} onClear={props.onClear} />}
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
