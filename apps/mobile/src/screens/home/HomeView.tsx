import { FlashList, type FlashListRef } from "@shopify/flash-list";
import type { Edition } from "@turnout/contract/editions";
import type { ApiEvent } from "@turnout/contract/events";
import { sizes, spacing } from "@turnout/design-tokens";
import { useIsFocused } from "expo-router";
import { CalendarBlank, CaretDown, CaretUp, MagnifyingGlass } from "phosphor-react-native";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AppState, View } from "react-native";
import { useReducedMotion, useSharedValue } from "react-native-reanimated";
import { fieldWords } from "@/copy/filters";
import { home } from "@/copy/home";
import { search } from "@/copy/search";
import { kmTo } from "@/model/distance";
import { duringBreak, holidayCard, homeBreak, homeEditions } from "@/model/editions";
import { formatEventDay } from "@/model/eventTime";
import {
  ANYTHING,
  bestWithout,
  countOf,
  type Field,
  type HomeFilters,
  type Kept,
  type Listed,
  matching,
  type NearPlace,
  promptsFor,
  sameFilters,
  without,
} from "@/model/homeFilters";
import { type HomeItem, homeItems } from "@/model/homeList";
import { openingMs } from "@/screens/boot/Opening";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState, type ErrorStateProps } from "@/ui/ErrorState";
import { BlurHeadline } from "@/ui/fx/BlurHeadline";
import { Mark } from "@/ui/fx/Mark";
import { useSettled } from "@/ui/fx/useSettled";
import { moments } from "@/ui/moments";
import { OfflineBar } from "@/ui/OfflineBar";
import { Icon } from "@/ui/primitives/Icon";
import { IconButton } from "@/ui/primitives/IconButton";
import { Press } from "@/ui/primitives/press";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { Text } from "@/ui/primitives/Text";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { EditionCard } from "./EditionCard";
import { EventTileRow, FeaturedCard, MoreHere } from "./EventCard";
import { FilterControl, Prompts } from "./FilterControl";
import { FilterSheet, type NearState } from "./FilterSheet";
import { HolidayCard } from "./HolidayCard";
import { homeLightX } from "./homeLight";
import { LIGHT_GONE, TabFade, TopEdge, TopLight } from "./TopLight";
import { useWave, WaveRow } from "./wave";

export type HomeList =
  | { status: "loading" }
  | { status: "error"; kind: NonNullable<ErrorStateProps["kind"]>; retrying?: boolean }
  /** Everything still to come. The filters are applied here. */
  | { status: "ready"; events: Listed[] };

export interface HomeViewProps {
  list: HomeList;
  /** The picks as last read. Undefined while there is no answer. */
  editions?: readonly Edition[];
  /** There are enough places to go for a way to them. Undefined while there is no answer. */
  places?: boolean;
  now: number;
  filters: HomeFilters;
  /** What Home opens on today, and what this weekend has left when that made it look further. */
  opening: { filters: HomeFilters; few: number | null };
  /** The area and the price Home opened on today. */
  remembered: Kept;
  /** What "Clear all" goes back to: the same with nothing remembered. */
  fresh: HomeFilters;
  /** `keep` is what to remember of it for other days: a prompt keeps nothing. */
  onChangeFilters: (filters: HomeFilters, keep: Partial<Kept>) => void;
  onReset: () => void;
  near: NearState;
  onFindNear: () => Promise<NearPlace | null>;
  /** Stops a Near me that is still looking, and takes back what came of the last one. */
  onLeaveNear: () => void;
  /** The phone has no connection: the list shown is the one saved on the phone. */
  offline: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onRetry: () => void;
  onOpenEvent: (eventId: string) => void;
  onOpenPicks: (slug: string) => void;
  onOpenPlaces: () => void;
  onSearch: () => void;
}

function dayTitle(item: Extract<HomeItem, { kind: "day" }>): string {
  return item.relative === "today" ? home.days.today : item.relative === "tomorrow" ? home.days.tomorrow : formatEventDay(item.date);
}

function dayMeta(item: Extract<HomeItem, { kind: "day" }>): string {
  const count = home.days.events(item.count);
  return item.relative === null ? count : `${formatEventDay(item.date)}, ${count}`;
}

interface EmptyProps extends Pick<HomeViewProps, "filters" | "now"> {
  events: readonly Listed[];
  onClear: () => void;
  onRemove: (field: Field) => void;
}

/** Nothing to show: it names the one choice to let go of and what that brings, or clears them all when no single one is enough. */
function Empty({ events, filters, now, onRemove, onClear }: EmptyProps) {
  if (sameFilters(filters, ANYTHING)) return <EmptyState icon={CalendarBlank} title={home.empty.title} body={home.empty.body} />;
  const best = bestWithout(events, filters, now);
  if (best === null) {
    return <EmptyState icon={CalendarBlank} title={home.empty.narrowed} action={{ title: home.empty.clear, onPress: onClear }} />;
  }
  const words = fieldWords(filters, best.field);
  return (
    <EmptyState
      icon={CalendarBlank}
      title={home.empty.narrowed}
      body={home.empty.without(words, best.count)}
      action={{ title: home.empty.drop(words), onPress: () => onRemove(best.field) }}
    />
  );
}

/** The header comes in line by line, and the rows follow it this much later. */
const ROWS_AFTER_MS = 380;
const NONE: Listed[] = [];
const NO_EDITIONS: readonly Edition[] = [];
const NO_CARDS: ReadonlySet<string> = new Set();

/**
 * What stands beside the list (the picks, the way to the places) as the list has room for it. A new answer waits until nobody can see the
 * rows move: while the list is `free`, or as another list comes up. So it never pushes the list down under a thumb.
 */
function useHeld<T>(answer: T, free: boolean, list: unknown): T {
  const [held, setHeld] = useState({ answer, list, free });
  // `held.free`: the answer that ends a pull comes together with the end of it.
  const next = free || held.free || held.list !== list ? answer : held.answer;
  if (next !== held.answer || free !== held.free || list !== held.list) setHeld({ answer: next, list, free });
  return next;
}

/** Whether the first rows have begun to show. They are drawn before that, with no light. */
function useRowsUp(settled: boolean): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    if (!settled) return;
    const timer = setTimeout(() => setUp(true), openingMs() + ROWS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [settled]);
  return up;
}

/** Whether the app is behind another one. */
function useAway(): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => setAway(state === "background"));
    return () => subscription.remove();
  }, []);
  return away;
}

/** The Events tab: the light, the mark and search, one control for every filter, and the list by day. */
export function HomeView(props: HomeViewProps) {
  const { list, now, filters, opening, onChangeFilters, onReset } = props;
  const focused = useIsFocused();
  const settled = useSettled(!useReducedMotion());
  const scroll = useSharedValue(0);
  const [atTop, setAtTop] = useState(true);
  const live = focused && atTop && settled;
  const [sheet, setSheet] = useState(false);
  // A notification or a link opens its page while the sheet is up, and a sheet stands over every page.
  if (sheet && !focused) setSheet(false);
  const leaveNear = useEffectEvent(props.onLeaveNear);
  useEffect(() => {
    if (!sheet) leaveNear();
  }, [sheet]);
  const [opened, setOpened] = useState(NO_CARDS);
  const [tradeOpen, setTradeOpen] = useState(false);

  const events = list.status === "ready" ? list.events : NONE;
  // Near me follows the person by itself, which is no other choice of theirs.
  const shown = list.status === "ready" ? JSON.stringify({ ...filters, near: filters.near !== null }) : list.status;
  const up = useRowsUp(settled);
  const away = useAway();
  const free = list.status !== "ready" || !up || away || !focused || props.refreshing;
  const places = useHeld(props.places, free, shown);
  const editions = homeEditions(useHeld(props.editions, free, shown) ?? NO_EDITIONS, filters, props.remembered, now);
  // Held by its slug, so events that start or end while the rows are in view do not take the card in or out. Its count is always today's.
  const holiday = useHeld(homeBreak(events, editions, filters, props.remembered, now), free, shown);
  const { items, hidden } =
    list.status === "ready"
      ? homeItems(matching(events, filters, now), {
          now,
          prompts: promptsFor(events, filters, now),
          places,
          editions,
          holiday: holidayCard(holiday, events, now),
          opened,
          tradeOpen,
        })
      : { items: [], hidden: new Map<string, number>() };
  const head = useWave({ on: "header", settled, delay: openingMs() });
  const rows = useWave({ on: shown, settled, ready: list.status !== "loading", delay: openingMs() + ROWS_AFTER_MS });

  const listRef = useRef<FlashListRef<HomeItem>>(null);
  const change = (next: HomeFilters, keep: Partial<Kept>) => {
    // A card half way down can choose too. The new list starts at its first event, with the control that names the choice in view.
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    setOpened(NO_CARDS);
    setTradeOpen(false);
    onChangeFilters(next, keep);
  };
  const remove = (field: Field) =>
    change(without(filters, field), field === "price" ? { price: "any" } : field === "where" ? { areas: [] } : {});

  const header = (
    <View>
      <WaveRow wave={head} index={0} className="flex-row items-center justify-between px-4">
        <View className="-ml-1.5 shrink flex-row items-center gap-1.5" style={{ minHeight: sizes.hitMin + spacing[2] }}>
          <Mark size={46} arrive ready={settled} delay={openingMs() + 160} />
          <Text variant="display" className="shrink font-display font-black uppercase" accessibilityRole="header">
            {home.wordmark}
          </Text>
        </View>
        <IconButton icon={MagnifyingGlass} label={search.open} onPress={props.onSearch} ring className="bg-stage/55" testID="home-search" />
      </WaveRow>
      <WaveRow wave={head} index={1} className="px-4 pt-2">
        <BlurHeadline key={String(settled)} lines={[home.title]} maxSize={64} delay={openingMs() + 120} />
      </WaveRow>
      {list.status === "error" ? null : (
        <WaveRow wave={head} index={2} className="pb-1 pt-3">
          <FilterControl
            filters={filters}
            opening={opening.filters}
            count={list.status === "ready" ? countOf(events, filters, now) : null}
            few={list.status === "ready" ? opening.few : null}
            onOpen={() => setSheet(true)}
            onRemove={remove}
            onReset={onReset}
          />
        </WaveRow>
      )}
    </View>
  );

  // The row that was in each place before this list, so one that is in both stays where it is.
  const [lists, setLists] = useState<{ on: string; keys: string[]; before: string[] }>({ on: shown, keys: [], before: [] });
  if (lists.on !== shown && list.status === "ready") {
    setLists({ on: shown, keys: items.map((item) => item.key), before: lists.keys });
  }

  const distance = (event: ApiEvent) => kmTo(filters.near?.exact ? filters.near : null, event.venue);
  const unfold = (eventId: string) => {
    moments.selection();
    setOpened((current) => new Set([...current, eventId]));
  };

  const row = (item: HomeItem, index: number) => {
    // A day's title brings its own room above it.
    const room = items[index + 1]?.kind === "day" ? "pb-1 pt-3" : "pb-5 pt-3";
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
    if (item.kind === "empty") {
      return (
        <Empty
          events={events}
          filters={filters}
          now={now}
          onRemove={remove}
          onClear={() => change(props.fresh, { areas: [], price: "any" })}
        />
      );
    }
    if (item.kind === "edition") {
      return (
        <View className={room}>
          <EditionCard edition={item.edition} onPress={props.onOpenPicks} />
        </View>
      );
    }
    if (item.kind === "holiday") {
      return (
        <View className={room}>
          <HolidayCard
            holiday={item.holiday}
            onPress={(slug) => {
              moments.selection();
              change(duringBreak(slug), {});
            }}
          />
        </View>
      );
    }
    if (item.kind === "featured") {
      const more = hidden.get(item.event.id) ?? 0;
      return (
        <View className="pb-5">
          <FeaturedCard event={item.event} distance={distance(item.event)} onPress={props.onOpenEvent} live={live} />
          {more > 0 ? (
            <View className="px-4">
              <MoreHere count={more} onPress={() => unfold(item.event.id)} testID={`more-${item.event.id}`} />
            </View>
          ) : null}
        </View>
      );
    }
    if (item.kind === "prompts") {
      return <Prompts prompts={item.prompts} onPick={(next) => change(next, {})} onPlaces={item.places ? props.onOpenPlaces : undefined} />;
    }
    if (item.kind === "trade") {
      return (
        <Press
          effect="dim"
          accessibilityRole="button"
          accessibilityLabel={`${home.trade}, ${home.days.events(item.count)}`}
          accessibilityState={{ expanded: item.open }}
          onPress={() => setTradeOpen(!item.open)}
          className="mx-4 mb-4 mt-2 min-h-14 flex-row items-center gap-3 border-t border-line py-3"
          testID="home-trade"
        >
          <Text variant="control" className="flex-1 text-muted">
            {home.trade}
          </Text>
          <Text variant="control" tabular className="text-muted">
            {item.count}
          </Text>
          <Icon icon={item.open ? CaretUp : CaretDown} size="sm" tone="muted" />
        </Press>
      );
    }
    return (
      <EventTileRow
        events={item.events}
        dated={item.dated}
        distance={distance}
        hidden={item.dated ? undefined : hidden}
        onUnfold={unfold}
        onPress={props.onOpenEvent}
      />
    );
  };

  return (
    <View className="flex-1 bg-bg" testID="home">
      <TopLight x={homeLightX(filters)} up={settled} on={live} scroll={scroll} />
      <SafeAreaView className="flex-1" edges={["top"]}>
        <OfflineBar offline={props.offline} />
        <View className="flex-1">
          <FlashList<HomeItem>
            ref={listRef}
            data={items}
            contentInsetAdjustmentBehavior="automatic"
            // The error sits in the middle of the room under the header.
            contentContainerStyle={list.status === "error" ? { flexGrow: 1 } : undefined}
            // FlashList keeps the first visible row in place when the data changes, which made a new choice's list jump down.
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
            renderItem={({ item, index }) => (
              <WaveRow wave={rows} index={index} kept={lists.before[index] === item.key}>
                {row(item, index)}
              </WaveRow>
            )}
            // One list for every state, so the header stays mounted.
            ListEmptyComponent={
              list.status === "loading" ? (
                <WaveRow wave={head} index={3} className="grow">
                  <View testID="home-loading">
                    <SkeletonRow card />
                    <SkeletonRow tiles />
                  </View>
                </WaveRow>
              ) : list.status === "error" ? (
                <WaveRow wave={rows} index={0} still className="grow">
                  <ErrorState kind={list.kind} onRetry={props.onRetry} retrying={list.retrying} />
                </WaveRow>
              ) : null
            }
          />
          <TopEdge scroll={scroll} />
        </View>
      </SafeAreaView>
      <TabFade />
      {sheet ? (
        <FilterSheet
          events={events}
          now={now}
          filters={filters}
          fresh={props.fresh}
          near={props.near}
          onFindNear={props.onFindNear}
          onLeaveNear={props.onLeaveNear}
          onShow={(next) => change(next, next.near === null ? { areas: next.areas, price: next.price } : { price: next.price })}
          onClose={() => setSheet(false)}
        />
      ) : null}
    </View>
  );
}
