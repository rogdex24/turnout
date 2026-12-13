import type { Meta, StoryObj } from "@storybook/react-native";
import { View } from "react-native";
import { Matrix } from "@/ui/storybook/Matrix";
import { GoingAloneActionView } from "./GoingAloneAction";

const meta: Meta = { title: "Screens/GoingAloneAction", component: GoingAloneActionView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

export const States: Story = {
  render: () => (
    <Matrix padded>
      <View className="gap-3 py-2">
        <GoingAloneActionView count={0} mine={null} started={false} onChange={noop} />
        <GoingAloneActionView count={4} mine={null} started={false} onChange={noop} />
        <GoingAloneActionView count={5} mine={{ tellHost: false }} started={false} onChange={noop} />
        <GoingAloneActionView count={5} mine={{ tellHost: true }} started={false} failed onChange={noop} />
        <GoingAloneActionView count={12} mine={undefined} started={false} onChange={noop} />
      </View>
    </Matrix>
  ),
};
