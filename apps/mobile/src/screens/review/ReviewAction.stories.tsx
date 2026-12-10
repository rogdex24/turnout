import type { Meta, StoryObj } from "@storybook/react-native";
import { View } from "react-native";
import { Matrix } from "@/ui/storybook/Matrix";
import { ReviewActionView } from "./ReviewAction";

const meta: Meta = { title: "Screens/ReviewAction", component: ReviewActionView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

export const States: Story = {
  render: () => (
    <Matrix padded>
      <View className="gap-3 py-2">
        <ReviewActionView action="iWent" onIWent={noop} onWrite={noop} />
        <ReviewActionView action="iWent" failed onIWent={noop} onWrite={noop} />
        <ReviewActionView action="waitForEnd" onIWent={noop} onWrite={noop} />
        <ReviewActionView action="write" onIWent={noop} onWrite={noop} />
        <ReviewActionView action="edit" onIWent={noop} onWrite={noop} />
      </View>
    </Matrix>
  ),
};
