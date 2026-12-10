import type { Meta, StoryObj } from "@storybook/react-native";
import { CheckCircle } from "phosphor-react-native";
import { Animated, View } from "react-native";
import { Enter, Reveal, useCelebrate } from "./motion";
import { Button } from "./primitives/Button";
import { Icon } from "./primitives/Icon";
import { Text } from "./primitives/Text";
import { Matrix } from "./storybook/Matrix";

const meta: Meta = { title: "UI/Motion" };

export default meta;
type Story = StoryObj;

export const EnterAndReveal: Story = {
  render: () => (
    <Matrix padded>
      <Enter className="gap-2 py-2">
        <Text variant="title">Entering section</Text>
        {["First", "Second", "Third", "Fourth"].map((label, index) => (
          <Reveal key={label} index={index} className="rounded-card border border-line bg-surface p-4">
            <Text>{label}</Text>
          </Reveal>
        ))}
      </Enter>
    </Matrix>
  ),
};

function CelebrateDemo() {
  const { style, celebrate } = useCelebrate();
  return (
    <View className="items-center gap-3 py-4">
      <Animated.View style={style}>
        <Icon icon={CheckCircle} weight="fill" />
      </Animated.View>
      <Button variant="secondary" title="Celebrate" onPress={() => celebrate(() => undefined)} />
    </View>
  );
}

export const Celebrate: Story = {
  render: () => (
    <Matrix padded>
      <CelebrateDemo />
    </Matrix>
  ),
};
