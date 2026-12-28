import { CaretRight, SlidersHorizontal, X } from "phosphor-react-native";
import { View } from "react-native";
import { fieldWords, whenWords, whereWords } from "@/copy/filters";
import { home } from "@/copy/home";
import { type Field, type HomeFilters, type Prompt, sameFilters } from "@/model/homeFilters";
import { EDGE } from "@/ui/IconWell";
import { moments } from "@/ui/moments";
import { Swap } from "@/ui/motion";
import { Icon } from "@/ui/primitives/Icon";
import { Press } from "@/ui/primitives/press";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";

const copy = home.control;

export interface FilterControlProps {
  filters: HomeFilters;
  /** Home's own choice for today. */
  opening: HomeFilters;
  /** The events on screen, or null while they load. */
  count: number | null;
  /** Home opened on a wider time by itself: what this weekend has left. */
  few: number | null;
  onOpen: () => void;
  /** Lets go of one field. */
  onRemove: (field: Field) => void;
  onReset: () => void;
}

/** What Home shows, in words and in one place: a press opens every filter. Kind and Price stand under it while they are on, each with its own way out. */
export function FilterControl({ filters, opening, count, few, onOpen, onRemove, onReset }: FilterControlProps) {
  const choice = `${whenWords(filters)}, ${whereWords(filters)}`;
  const found = count === null ? null : copy.found(count, filters.near !== null);
  const tokens = (["kinds", "price"] as const).filter((field) => fieldWords(filters, field) !== "" && filters[field] !== "any");
  const own = sameFilters(filters, opening);
  const wide = own && few !== null ? copy.few(few, filters.when === "week" ? copy.wider.week : copy.wider.any) : null;
  const spoken = [choice, ...tokens.map((field) => fieldWords(filters, field))].join(", ");
  return (
    <View className="px-4">
      <Press
        effect="scale"
        accessibilityRole="button"
        accessibilityLabel={copy.label(spoken.charAt(0).toLowerCase() + spoken.slice(1), found ?? home.days.loading)}
        accessibilityState={{ disabled: count === null }}
        disabled={count === null}
        onPress={onOpen}
        className="flex-row items-center gap-3 rounded-card border border-outline bg-surface-raised py-2.5 pl-4 pr-3.5"
        style={{ minHeight: 72, boxShadow: EDGE }}
        testID="home-filters"
      >
        <View className="min-w-0 flex-1">
          <Swap on={choice}>
            <Text variant="title">{choice}</Text>
          </Swap>
          <Swap on={found ?? ""}>
            <Text variant="meta" tabular className="mt-0.5 text-muted" accessibilityLiveRegion="polite" testID="home-count">
              {found ?? home.days.loading}
            </Text>
          </Swap>
        </View>
        <View className="flex-row items-center gap-1.5">
          <Icon icon={SlidersHorizontal} size="sm" />
          <Text variant="control" className="font-semibold">
            {copy.filters}
          </Text>
        </View>
      </Press>
      {wide ? (
        <Text variant="meta" className="mt-2.5 text-muted" testID="home-few">
          {wide}
        </Text>
      ) : null}
      {tokens.length > 0 || !own ? (
        <View className="mt-2 flex-row flex-wrap items-center gap-2">
          {tokens.map((field) => {
            const words = fieldWords(filters, field);
            return (
              <Press
                key={field}
                effect="scaleSmall"
                accessibilityRole="button"
                accessibilityLabel={copy.remove(words)}
                onPress={() => {
                  moments.selection();
                  onRemove(field);
                }}
                className="min-h-11 shrink flex-row items-center gap-2 rounded-pill bg-ink py-2 pl-4 pr-3"
                testID={`token-${field}`}
              >
                <Text variant="control" className="shrink text-bg" numberOfLines={2}>
                  {words}
                </Text>
                <Icon icon={X} size="sm" tone="onPrimary" />
              </Press>
            );
          })}
          {own ? null : (
            <TextButton
              title={copy.back(whenWords(opening))}
              onPress={onReset}
              className={tokens.length === 0 ? "-ml-3" : undefined}
              testID="home-reset"
            />
          )}
        </View>
      ) : null}
    </View>
  );
}

interface PromptRowProps {
  say: string;
  means: string;
  /** The events it finds. A row that is no question of events has none. */
  count?: number;
  /** A line stands over it. */
  ruled: boolean;
  onPress: () => void;
  testID: string;
}

function PromptRow({ say, means, count, ruled, onPress, testID }: PromptRowProps) {
  const label = [say, means, count === undefined ? null : home.days.events(count)].filter(Boolean).join(". ");
  return (
    <View>
      {ruled ? <View className="mx-4 h-px bg-line" /> : null}
      <Press
        effect="dim"
        accessibilityRole="button"
        accessibilityLabel={`${label}.`}
        onPress={onPress}
        className="min-h-16 flex-row items-center gap-3 px-4 py-2.5"
        testID={testID}
      >
        <View className="min-w-0 flex-1">
          <Text variant="title">{say}</Text>
          <Text variant="meta" className="text-muted">
            {means}
          </Text>
        </View>
        {count === undefined ? null : (
          <Text variant="title-large" tabular>
            {count}
          </Text>
        )}
        <Icon icon={CaretRight} size="sm" tone="muted" />
      </Press>
    </View>
  );
}

export interface PromptsProps {
  prompts: readonly Prompt[];
  onPick: (filters: HomeFilters) => void;
  /** The way to the places, last of all. Without prompts it is the whole card. */
  onPlaces?: () => void;
}

/** Things a person would say, each a ready set of filters with the events it finds, and the way to the places. */
export function Prompts({ prompts, onPick, onPlaces }: PromptsProps) {
  return (
    <View className="mx-4 mb-5 overflow-hidden rounded-card border border-line bg-surface" style={{ boxShadow: EDGE }} testID="prompts">
      {prompts.length > 0 ? (
        <Text variant="control" accessibilityRole="header" className="px-4 pb-1 pt-4 text-muted">
          {home.prompts.title}
        </Text>
      ) : null}
      {prompts.map(({ name, filters, count }, index) => (
        <PromptRow
          key={name}
          {...home.prompts.rows[name]}
          count={count}
          ruled={index > 0}
          onPress={() => {
            moments.selection();
            onPick(filters);
          }}
          testID={`prompt-${name}`}
        />
      ))}
      {onPlaces ? <PromptRow {...home.prompts.places} ruled={prompts.length > 0} onPress={onPlaces} testID="home-places" /> : null}
    </View>
  );
}
