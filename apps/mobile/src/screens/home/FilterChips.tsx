import { colors, sizes } from "@turnout/design-tokens";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { home } from "@/copy/home";
import { ACTIVITY_CHIPS, type HomeFilters, toggleActivity } from "@/model/homeFilters";
import { fade } from "@/ui/fx/light";
import { moments } from "@/ui/moments";
import { Chip } from "@/ui/primitives/Chip";
import { Press } from "@/ui/primitives/press";
import { Text } from "@/ui/primitives/Text";

const SLIDE = { damping: 19, stiffness: 210, mass: 1 };

export interface FilterChipsProps {
  filters: HomeFilters;
  onChange: (filters: HomeFilters) => void;
}

const WINDOWS = ["weekend", "upcoming"] as const;
const PAD = 4;

/** "This weekend" or "Upcoming", one of the two always on. The light behind the chosen one slides over to the other. */
export function WindowToggle({ filters, onChange }: FilterChipsProps) {
  const [width, setWidth] = useState(0);
  const chosen = WINDOWS.indexOf(filters.window);
  const at = useSharedValue(chosen);
  useEffect(() => {
    at.set(withSpring(chosen, SLIDE));
  }, [at, chosen]);
  const half = Math.max(0, (width - 2 * PAD) / 2);
  const thumb = useAnimatedStyle(() => {
    // Between the two it is stretched along the way and a little flatter, like a drop.
    const between = 1 - Math.abs(1 - 2 * Math.max(0, Math.min(1, at.get())));
    return { transform: [{ translateX: at.get() * half }, { scaleX: 1 + between * 0.16 }, { scaleY: 1 - between * 0.12 }] };
  });
  const pick = (window: HomeFilters["window"]) => {
    if (window === filters.window) return;
    moments.selection();
    onChange({ ...filters, window });
  };
  return (
    <View
      className="mx-4 flex-row rounded-pill border border-line"
      style={{
        padding: PAD - 1,
        backgroundColor: fade(colors.dark.stage, 0.5),
        boxShadow: `inset 0 2px 6px ${fade(colors.dark.stage, 0.8)}`,
      }}
      accessibilityLabel={home.window.label}
      testID="window-toggle"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <Animated.View
        className="absolute rounded-pill bg-ink"
        style={[
          {
            left: PAD - 1,
            top: PAD - 1,
            bottom: PAD - 1,
            width: half,
          },
          thumb,
        ]}
      />
      {WINDOWS.map((window) => {
        const selected = filters.window === window;
        return (
          <Press
            key={window}
            effect="scaleSmall"
            accessibilityRole="button"
            accessibilityLabel={home.window[window]}
            accessibilityState={{ selected }}
            className="flex-1 items-center justify-center rounded-pill px-3"
            style={{ minHeight: sizes.hitMin }}
            onPress={() => pick(window)}
            testID={`window-${window}`}
          >
            <Text variant="control" className={selected ? "text-center font-semibold text-bg" : "text-center text-ink"}>
              {home.window[window]}
            </Text>
          </Press>
        );
      })}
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
      // The room above and below is for the glow, which the row would cut off.
      className="-my-3"
      contentContainerClassName="gap-2 px-4 py-3"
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
