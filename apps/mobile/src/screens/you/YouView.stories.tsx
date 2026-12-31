import type { Meta, StoryObj } from "@storybook/react-native";
import { Matrix } from "@/ui/storybook/Matrix";
import { YouView, type YouViewProps } from "./YouView";

const meta: Meta = { title: "Screens/You", component: YouView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
const base: YouViewProps = {
  firstName: "Ananya",
  location: true,
  phoneLocationOff: false,
  usageData: true,
  noticeVersion: "2026-10-26",
  evenings: 3,
  onOpen: noop,
  onLocation: noop,
  onGame: noop,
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
export const LocationOff: Story = { render: () => frame({ location: false }) };
export const PhoneLocationOff: Story = { render: () => frame({ location: false, phoneLocationOff: true }) };
export const NoEvenings: Story = { render: () => frame({ evenings: 0 }) };
export const NoNameYet: Story = { render: () => frame({ firstName: null }) };
