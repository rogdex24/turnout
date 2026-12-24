import type { Meta, StoryObj } from "@storybook/react-native";
import { Stage } from "@/ui/fx/Stage";
import { Matrix } from "@/ui/storybook/Matrix";
import { WelcomeView } from "./WelcomeView";

const meta: Meta = { title: "Screens/Welcome", component: WelcomeView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

export const FirstCard: Story = {
  render: () => (
    <Matrix framed>
      <Stage>
        <WelcomeView onDone={noop} />
      </Stage>
    </Matrix>
  ),
};
export const SecondCard: Story = {
  render: () => (
    <Matrix framed>
      <Stage>
        <WelcomeView onDone={noop} initialIndex={1} />
      </Stage>
    </Matrix>
  ),
};
export const LastCard: Story = {
  render: () => (
    <Matrix framed>
      <Stage>
        <WelcomeView onDone={noop} initialIndex={2} />
      </Stage>
    </Matrix>
  ),
};
