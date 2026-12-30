import { breakDays, comingBreak } from "@turnout/contract/holidays";
import { motion, sizes, springs } from "@turnout/design-tokens";
import { CaretRight, Check, MapPinLine, type Icon as PhosphorIcon } from "phosphor-react-native";
import { type ReactNode, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { filterCopy as copy, fieldWords, isDay, kindLabel, whenWords } from "@/copy/filters";
import { home } from "@/copy/home";
import { areaLabel } from "@/model/eventList";
import { formatDayRange, formatEventDay } from "@/model/eventTime";
import {
  ACTIVITIES,
  areasIn,
  countOf,
  type HomeFilters,
  isWest,
  KINDS,
  type Listed,
  type NearPlace,
  options,
  PARTS,
  PRICES,
  toggled,
  unknown,
  WEST,
  WHENS,
} from "@/model/homeFilters";
import { useAnnounce } from "@/ui/announce";
import { CATEGORY_GLYPH } from "@/ui/CategoryIcon";
import { cn } from "@/ui/cn";
import { LiftSheet } from "@/ui/fx/LiftSheet";
import { moments } from "@/ui/moments";
import { FadeIn, Pop } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Icon } from "@/ui/primitives/Icon";
import { Note } from "@/ui/primitives/Note";
import { Press } from "@/ui/primitives/press";
import { Row } from "@/ui/primitives/Row";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { useFontScale } from "@/ui/textScale";
import { useColors } from "@/ui/theme";

/** What came of the last tap on Near me: the phone is still looking, or why it could not say where it is. */
export type NearState = "idle" | "finding" | "off" | "not_found";

export interface FilterSheetProps {
  events: readonly Listed[];
  now: number;
  /** What is on now. The sheet works on a copy: closing it any other way than Show changes nothing. */
  filters: HomeFilters;
  /** What "Clear all" goes back to. */
  fresh: HomeFilters;
  near: NearState;
  /** Finds the person, asking for their location when it has to. Null when there is no place to use. */
  onFindNear: () => Promise<NearPlace | null>;
  /** Another place was picked: stops the looking and takes back what came of it. */
  onLeaveNear: () => void;
  onShow: (filters: HomeFilters) => void;
  onClose: () => void;
}

type Page = "main" | "day" | "where" | "kinds";
const TITLES: Record<Page, string> = { main: copy.title, day: copy.pickDay, where: copy.where, kinds: copy.kind };

/** Every filter Home has, in one sheet. Each option says how many events it leaves with the others kept, and one that leaves none is off. */
export function FilterSheet({ events, now, filters, fresh, near, onFindNear, onLeaveNear, onShow, onClose }: FilterSheetProps) {
  const { bottom } = useSafeAreaInsets();
  const [draft, setDraft] = useState(filters);
  const [page, setPage] = useState<Page>("main");
  /** An inner page has been open, so the main one comes back from its side. */
  const [went, setWent] = useState(false);
  const total = countOf(events, draft, now);
  const show = copy.show(total);
  const [first] = useState(show);
  useAnnounce(show === first ? null : show);

  const change = (next: Partial<HomeFilters>) => {
    moments.selection();
    if ("areas" in next) onLeaveNear();
    setDraft((current) => ({ ...current, ...next }));
  };
  const pickAreas = (areas: readonly string[]) => change({ areas, near: null });
  const findNear = async () => {
    const place = await onFindNear();
    if (place !== null) change({ near: place, areas: [] });
  };

  const count = (next: Partial<HomeFilters>) => countOf(events, { ...draft, ...next }, now);
  const back = () => setPage("main");
  const go = (inner: Page) => {
    setWent(true);
    setPage(inner);
  };

  const main = () => {
    const holiday = comingBreak(now);
    const days = holiday && breakDays(holiday, now);
    const noPrice = draft.price === "any" ? 0 : unknown(events, draft, "price", now);
    return (
      <>
        <Group title={copy.when} radio>
          {WHENS.map((when) => (
            <Choice
              key={when}
              label={copy.whens[when] ?? when}
              count={count({ when })}
              on={draft.when === when}
              onPress={() => change({ when })}
              testID={`when-${when}`}
            />
          ))}
          {holiday && days ? (
            <Choice
              label={holiday.name}
              sub={formatDayRange(days.from, days.to, false)}
              count={count({ when: holiday.slug })}
              on={draft.when === holiday.slug}
              onPress={() => change({ when: holiday.slug })}
              testID="when-holiday"
            />
          ) : null}
          <Choice
            label={isDay(draft.when) ? formatEventDay(draft.when) : copy.pickDay}
            count={isDay(draft.when) ? total : null}
            on={isDay(draft.when)}
            onPress={() => go("day")}
            testID="when-day"
          />
        </Group>
        <Group title={copy.part}>
          {PARTS.map((part) => (
            <Choice
              key={part}
              third
              role="checkbox"
              label={copy.parts[part]}
              sub={copy.partHours[part]}
              count={count({ part })}
              on={draft.part === part}
              onPress={() => change({ part: draft.part === part ? null : part })}
              testID={`part-${part}`}
            />
          ))}
        </Group>
        <View className="-mx-5 mt-5 border-y border-line">
          <Row
            title={copy.where}
            sub={draft.areas.length === 0 && draft.near === null ? copy.anywhere : fieldWords(draft, "where")}
            caret
            onPress={() => go("where")}
            className="px-5"
            testID="filter-where"
          />
          <View className="mx-5 h-px bg-line" />
          <Row
            title={copy.kind}
            sub={draft.kinds.length === 0 ? copy.anything : fieldWords(draft, "kinds")}
            caret
            onPress={() => go("kinds")}
            className="px-5"
            testID="filter-kinds"
          />
        </View>
        <Group title={copy.price} radio>
          {PRICES.map((price) => (
            <Choice
              key={price}
              third
              label={copy.prices[price]}
              count={count({ price })}
              on={draft.price === price}
              onPress={() => change({ price })}
              testID={`price-${price}`}
            />
          ))}
        </Group>
        {noPrice > 0 ? <Aside>{copy.noPrice(noPrice)}</Aside> : null}
      </>
    );
  };

  const day = () =>
    [...new Set(events.map(({ date }) => date))]
      .map((date) => ({ date, count: count({ when: date }) }))
      .filter((option) => option.count > 0)
      .map((option) => (
        <OptionRow
          key={option.date}
          role="radio"
          label={formatEventDay(option.date)}
          count={option.count}
          on={draft.when === option.date}
          onPress={() => {
            change({ when: option.date });
            back();
          }}
          testID={`day-${option.date}`}
        />
      ));

  const where = () => {
    const west = isWest(draft.areas);
    const noArea = unknown(events, draft, "areas", now);
    return (
      <>
        <OptionRow
          role="radio"
          icon={MapPinLine}
          label={copy.near}
          sub={copy.nearSub}
          count={draft.near === null ? null : total}
          on={draft.near !== null}
          busy={near === "finding"}
          onPress={() => void findNear()}
          testID="area-near"
        />
        {near === "off" || near === "not_found" ? (
          <Note icon={MapPinLine} live className="my-2">
            {home.near[near]}
          </Note>
        ) : null}
        <OptionRow
          role="radio"
          label={copy.anywhere}
          count={count({ areas: [], near: null })}
          on={draft.areas.length === 0 && draft.near === null}
          onPress={() => pickAreas([])}
          testID="area-all"
        />
        <OptionRow
          role="radio"
          label={copy.west}
          count={count({ areas: WEST, near: null })}
          on={west}
          onPress={() => pickAreas(WEST)}
          testID="area-west"
        />
        <View className="my-2 h-px bg-line" />
        {options(events, now, new Set([...draft.areas, ...areasIn(events)]), draft.areas, (area) => ({
          ...draft,
          areas: [area],
          near: null,
        })).map(({ value, count }) => (
          <OptionRow
            key={value}
            label={areaLabel(value) ?? value}
            count={count}
            on={draft.areas.includes(value)}
            onPress={() => pickAreas(toggled(draft.areas, value))}
            testID={`area-${value}`}
          />
        ))}
        {noArea > 0 ? <Aside>{copy.noArea(noArea)}</Aside> : null}
      </>
    );
  };

  const kinds = () => {
    const noKind = unknown(events, draft, "kinds", now);
    const list = (values: readonly string[]) =>
      options(events, now, values, draft.kinds, (kind) => ({ ...draft, kinds: [kind] })).map(({ value, count }) => (
        <OptionRow
          key={value}
          icon={value in CATEGORY_GLYPH ? CATEGORY_GLYPH[value as keyof typeof CATEGORY_GLYPH] : undefined}
          label={kindLabel(value)}
          count={count}
          on={draft.kinds.includes(value)}
          onPress={() => change({ kinds: toggled(draft.kinds, value) })}
          testID={`kind-${value}`}
        />
      ));
    const exact = list(ACTIVITIES);
    return (
      <>
        <OptionRow
          role="radio"
          label={copy.anything}
          count={count({ kinds: [] })}
          on={draft.kinds.length === 0}
          onPress={() => change({ kinds: [] })}
          testID="kind-all"
        />
        <View className="my-2 h-px bg-line" />
        {list(KINDS)}
        {exact.length > 0 ? (
          <Text variant="control" accessibilityRole="header" className="mb-1 mt-5 text-stage-muted">
            {copy.moreExactly}
          </Text>
        ) : null}
        {exact}
        {noKind > 0 ? <Aside>{copy.noKind(noKind)}</Aside> : null}
      </>
    );
  };

  const pages: Record<Page, () => ReactNode> = { main, day, where, kinds };
  return (
    <LiftSheet
      title={page === "main" ? TITLES.main : page === "day" && isDay(draft.when) ? whenWords(draft) : TITLES[page]}
      onBack={page === "main" ? undefined : back}
      onClose={onClose}
      testID="filters"
    >
      {(leave) => (
        <>
          <Slide key={page} from={page !== "main" ? 1 : went ? -1 : 0}>
            <ScrollView
              className="flex-1"
              contentContainerClassName="px-5 pb-6 pt-1"
              showsVerticalScrollIndicator={false}
              testID={`filters-${page}`}
            >
              {pages[page]()}
            </ScrollView>
          </Slide>
          <View className="flex-row items-center gap-2 border-t border-line pl-2 pr-5 pt-3" style={{ paddingBottom: Math.max(bottom, 12) }}>
            <TextButton
              title={copy.clear}
              onPress={() => {
                change(fresh);
                back();
              }}
              testID="filters-clear"
            />
            <View className="flex-1" accessibilityLiveRegion="polite">
              <Button
                title={show}
                disabled={total === 0}
                onPress={() => {
                  if (leave(onClose)) onShow(draft);
                }}
                testID="filters-show"
              />
            </View>
          </View>
        </>
      )}
    </LiftSheet>
  );
}

/** How far a page of the sheet comes from the side it stands on. */
const SLIDE = 40;

/** One page of the sheet taking another's place: an inner page comes from the right (1), the main one back from the left (-1). At 0 it is just there. */
function Slide({ from, children }: { from: 1 | 0 | -1; children: ReactNode }) {
  const still = useReducedMotion();
  const at = useSharedValue(1);
  const light = useSharedValue(from === 0 ? 1 : 0);
  useEffect(() => {
    at.set(withSpring(0, springs.gentle));
    light.set(withTiming(1, { duration: motion.fadeMs }));
  }, [at, light]);
  const style = useAnimatedStyle(() => ({ opacity: light.get(), transform: [{ translateX: still ? 0 : at.get() * from * SLIDE }] }));
  return (
    <Animated.View className="flex-1" style={style}>
      {children}
    </Animated.View>
  );
}

function Group({ title, radio = false, children }: { title: string; radio?: boolean; children: ReactNode }) {
  return (
    <View className="mt-5" accessibilityRole={radio ? "radiogroup" : undefined} accessibilityLabel={radio ? title : undefined}>
      <Text variant="control" accessibilityRole="header" className="mb-2 text-stage-muted">
        {title}
      </Text>
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  );
}

function Aside({ children }: { children: string }) {
  return (
    <FadeIn>
      <Text variant="meta" className="mt-3 text-stage-muted" accessibilityLiveRegion="polite">
        {children}
      </Text>
    </FadeIn>
  );
}

interface ChoiceProps {
  label: string;
  sub?: string;
  /** Null for the cell that opens a page and has nothing picked yet. */
  count: number | null;
  on: boolean;
  /** Three to a row. The others are two. */
  third?: boolean;
  role?: "radio" | "checkbox";
  onPress: () => void;
  testID: string;
}

/** One cell of a short set. On, it fills with ivory and has a tick. */
function Choice({ label, sub, count, on, third = false, role = "radio", onPress, testID }: ChoiceProps) {
  const colors = useColors();
  const off = count === 0 && !on;
  const fill = useSharedValue(on ? 1 : 0);
  useEffect(() => fill.set(withTiming(on ? 1 : 0, { duration: motion.swapMs })), [on, fill]);
  const lit = useAnimatedStyle(() => ({ opacity: fill.get() }));
  // The longest word fits a third of the narrowest phone at the default text size and at none above it.
  const atDefault = useFontScale() <= 1;
  return (
    <Press
      effect="scaleSmall"
      accessibilityRole={count === null ? "button" : role}
      accessibilityLabel={count === null ? label : copy.option(sub ? `${label}, ${sub}` : label, count)}
      accessibilityState={count === null ? undefined : { checked: on, disabled: off }}
      disabled={off}
      onPress={onPress}
      className={cn(
        "grow justify-center overflow-hidden rounded-card border bg-stage px-3 py-2",
        third && atDefault ? "basis-[29%]" : "basis-[45%]",
        on ? "border-ink" : "border-outline",
        off && "opacity-40",
      )}
      style={{ minHeight: sizes.row }}
      testID={testID}
    >
      <Animated.View className="absolute inset-0 bg-ink" style={lit} />
      <Text variant="control" className={cn("font-semibold", on ? "text-bg" : "text-on-photo")}>
        {label}
      </Text>
      {sub ? (
        <Text variant="meta" className={on ? "text-bg" : "text-stage-muted"}>
          {sub}
        </Text>
      ) : null}
      <View className="flex-row items-center gap-1">
        {on ? (
          <Pop on={on}>
            <Check size={14} color={colors.bg} weight="bold" />
          </Pop>
        ) : null}
        {count === null ? (
          <CaretRight size={14} color={colors.stageMuted} />
        ) : (
          <Text variant="meta" tabular className={on ? "text-bg" : "text-stage-muted"}>
            {count === 0 ? copy.none : count}
          </Text>
        )}
      </View>
    </Press>
  );
}

interface OptionRowProps {
  label: string;
  sub?: string;
  icon?: PhosphorIcon;
  /** Null when it cannot be known yet: Near me before the phone has found itself. */
  count: number | null;
  on: boolean;
  role?: "radio" | "checkbox";
  busy?: boolean;
  onPress: () => void;
  testID: string;
}

/** One line of a long set: a box that fills with a tick, the words, and how many events it leaves. */
function OptionRow({ label, sub, icon, count, on, role = "checkbox", busy = false, onPress, testID }: OptionRowProps) {
  const colors = useColors();
  const off = count === 0 && !on;
  const words = sub ? `${label}, ${sub}` : label;
  return (
    <Press
      effect="dim"
      accessibilityRole={role}
      accessibilityLabel={count === null ? words : copy.option(words, count)}
      accessibilityState={{ checked: on, disabled: off || busy, busy }}
      disabled={off || busy}
      onPress={onPress}
      testID={testID}
    >
      {/* The dimming is in here because the press sets the opacity of its own box. */}
      <View className={cn("flex-row items-center gap-3 py-1.5", (off || busy) && "opacity-40")} style={{ minHeight: 52 }}>
        <View
          className={cn(
            "size-6 items-center justify-center border",
            role === "radio" ? "rounded-pill" : "rounded-md",
            on ? "border-ink bg-ink" : "border-outline",
          )}
        >
          <Pop on={on}>{on ? <Check size={16} color={colors.bg} weight="bold" /> : null}</Pop>
        </View>
        {icon ? <Icon icon={icon} size="sm" tone={on ? "ink" : "muted"} /> : null}
        <View className="flex-1">
          <Text variant="body" className="font-medium text-on-photo">
            {label}
          </Text>
          {sub ? (
            <Text variant="meta" className="text-stage-muted">
              {sub}
            </Text>
          ) : null}
        </View>
        {count === null ? null : (
          <Text variant="body" tabular className="text-stage-muted">
            {count === 0 ? copy.none : count}
          </Text>
        )}
      </View>
    </Press>
  );
}
