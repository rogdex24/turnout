import { ScrollView } from "react-native";
import { home } from "@/copy/home";
import { moments } from "@/ui/moments";
import { Chip } from "@/ui/primitives/Chip";

export interface AreaPillsProps {
  areas: { slug: string; label: string }[];
  /** The chosen area's slug, or null for every area. */
  selected: string | null;
  onSelect: (slug: string | null) => void;
}

/** One row of area pills that scrolls sideways. "All areas" comes first and is on by default. */
export function AreaPills({ areas, selected, onSelect }: AreaPillsProps) {
  const pick = (slug: string | null) => {
    if (slug !== selected) moments.selection();
    onSelect(slug);
  };
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={home.areas.label}
      // The room above and below is for the glow, which the row would cut off.
      className="-my-3"
      contentContainerClassName="gap-2 px-4 py-3"
      testID="area-pills"
    >
      <Chip label={home.areas.all} selected={selected === null} onPress={() => pick(null)} testID="area-all" />
      {areas.map((area) => (
        <Chip
          key={area.slug}
          label={area.label}
          selected={selected === area.slug}
          onPress={() => pick(area.slug)}
          testID={`area-${area.slug}`}
        />
      ))}
    </ScrollView>
  );
}
