import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
import { View } from "react-native";
import { DEFAULT_HOME_FILTERS, type HomeFilters } from "@/model/homeFilters";
import { Matrix } from "@/ui/storybook/Matrix";
import { TagChips, WindowToggle } from "./FilterChips";

const meta: Meta = { title: "Screens/HomeFilters", component: TagChips };

export default meta;
type Story = StoryObj;

function Live({ initial }: { initial: HomeFilters }) {
  const [filters, setFilters] = useState(initial);
  return (
    <View className="gap-2 py-2">
      <WindowToggle filters={filters} onChange={setFilters} />
      <TagChips filters={filters} onChange={setFilters} />
    </View>
  );
}

export const Default: Story = {
  render: () => (
    <Matrix>
      <Live initial={DEFAULT_HOME_FILTERS} />
    </Matrix>
  ),
};
export const WeekendSoloRunning: Story = {
  render: () => (
    <Matrix>
      <Live initial={{ ...DEFAULT_HOME_FILTERS, window: "weekend", solo: true, activity: "running" }} />
    </Matrix>
  ),
};
