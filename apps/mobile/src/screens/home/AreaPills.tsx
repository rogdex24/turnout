import { ScrollView } from "react-native";
import { home } from "@/copy/home";
import { Chip } from "@/ui/primitives/Chip";

export interface AreaPillsProps {
  areas: { slug: string; label: string }[];
  /** The chosen area's slug, or null for every area. */
  selected: string | null;
  onSelect: (slug: string | null) => void;
  /** Near me is on. */
  near: boolean;
  /** The phone is being asked where it is. */
  finding: boolean;
  onNear: () => void;
}

/** One row of area pills that scrolls sideways: "Near me", then "All areas", which is on by default, then the areas. One is on at a time. */
export function AreaPills({ areas, selected, onSelect, near, finding, onNear }: AreaPillsProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={home.areas.label}
      contentContainerClassName="gap-2 px-4"
      testID="area-pills"
    >
      <Chip
        label={home.areas.near}
        selected={near}
        onPress={onNear}
        disabled={finding}
        accessibilityState={{ selected: near, disabled: finding, busy: finding }}
        className={finding ? "opacity-40" : undefined}
        testID="area-near"
      />
      <Chip label={home.areas.all} selected={selected === null && !near} onPress={() => onSelect(null)} testID="area-all" />
      {areas.map((area) => (
        <Chip
          key={area.slug}
          label={area.label}
          selected={selected === area.slug}
          onPress={() => onSelect(area.slug)}
          testID={`area-${area.slug}`}
        />
      ))}
    </ScrollView>
  );
}
