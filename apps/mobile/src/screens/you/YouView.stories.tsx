import type { Meta, StoryObj } from "@storybook/react-native";
import { Matrix } from "@/ui/storybook/Matrix";
import { YouView, type YouViewProps } from "./YouView";

const meta: Meta = { title: "Screens/You", component: YouView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
const base: YouViewProps = {
  firstName: "Ananya",
  usageData: true,
  noticeVersion: "2026-10-26",
  onOpen: noop,
  onUsageData: noop,
  onSignOut: noop,
};

function frame(props: Partial<YouViewProps>) {
  return (
    <Matrix framed>
      <YouView {...base} {...props} />
    </Matrix>
  );
}

export const Default: Story = { render: () => frame({}) };
export const UsageDataOff: Story = { render: () => frame({ usageData: false }) };
export const NoNameYet: Story = { render: () => frame({ firstName: null }) };
