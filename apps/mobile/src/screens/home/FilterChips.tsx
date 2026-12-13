import { ScrollView, View } from "react-native";
import { home } from "@/copy/home";
import { ACTIVITY_CHIPS, type HomeFilters, toggleActivity } from "@/model/homeFilters";
import { moments } from "@/ui/moments";
import { Chip } from "@/ui/primitives/Chip";

export interface FilterChipsProps {
  filters: HomeFilters;
  onChange: (filters: HomeFilters) => void;
}

/** "This weekend" or "Upcoming", one of the two always on. */
export function WindowToggle({ filters, onChange }: FilterChipsProps) {
  const pick = (window: HomeFilters["window"]) => {
    if (window === filters.window) return;
    moments.selection();
    onChange({ ...filters, window });
  };
  return (
    <View className="flex-row gap-2 px-4" accessibilityLabel={home.window.label} testID="window-toggle">
      <Chip label={home.window.weekend} selected={filters.window === "weekend"} onPress={() => pick("weekend")} testID="window-weekend" />
      <Chip
        label={home.window.upcoming}
        selected={filters.window === "upcoming"}
        onPress={() => pick("upcoming")}
        testID="window-upcoming"
      />
    </View>
  );
}

/** One sideways row: Solo-friendly, Beginner-friendly and Welcoming to newcomers toggle on their own, then one activity at a time. */
export function TagChips({ filters, onChange }: FilterChipsProps) {
  const change = (next: HomeFilters) => {
    moments.selection();
    onChange(next);
  };
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={home.chips.label}
      contentContainerClassName="gap-2 px-4"
      testID="tag-chips"
    >
      <Chip
        label={home.chips.solo}
        selected={filters.solo}
        onPress={() => change({ ...filters, solo: !filters.solo })}
        testID="chip-solo"
      />
      <Chip
        label={home.chips.beginner}
        selected={filters.beginner}
        onPress={() => change({ ...filters, beginner: !filters.beginner })}
        testID="chip-beginner"
      />
      <Chip
        label={home.chips.welcoming}
        selected={filters.welcoming}
        onPress={() => change({ ...filters, welcoming: !filters.welcoming })}
        testID="chip-welcoming"
      />
      {ACTIVITY_CHIPS.map((chip) => (
        <Chip
          key={chip.slug}
          label={chip.label}
          selected={filters.activity === chip.slug}
          onPress={() => change(toggleActivity(filters, chip.slug))}
          testID={`chip-${chip.slug}`}
        />
      ))}
    </ScrollView>
  );
}
