import type { Meta, StoryObj } from "@storybook/react-native";
import { signin } from "@/copy/signin";
import { Stage } from "@/ui/fx/Stage";
import { Matrix } from "@/ui/storybook/Matrix";
import { CountrySheet } from "./CountrySheet";
import { SAMPLE_DRAFT, SAMPLE_NATIONAL } from "./fixtures";
import { PhoneView, type PhoneViewProps } from "./PhoneView";
import { EMPTY_PHONE, readPhone } from "./phone";

const meta: Meta = { title: "Screens/SignInPhone", component: PhoneView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

/** The step on its stage, still, at every text size. */
const step = (props: Partial<PhoneViewProps>) => () => (
  <Matrix framed>
    <Stage on={false}>
      <PhoneView value={SAMPLE_DRAFT} complete onChangeText={noop} onCountry={noop} onSend={noop} onBack={noop} {...props} />
    </Stage>
  </Matrix>
);

export const Empty: Story = { render: step({ value: EMPTY_PHONE, complete: false }) };
export const Filled: Story = { render: step({}) };
export const Sending: Story = { render: step({ sending: true }) };
export const NoWhatsApp: Story = { render: step({ value: EMPTY_PHONE, complete: false, noWhatsApp: true }) };
export const BadNumber: Story = {
  render: step({ value: readPhone(SAMPLE_NATIONAL.slice(0, 5), "IN"), complete: false, error: signin.phone.errors.short("91") }),
};
export const Refused: Story = { render: step({ error: signin.phone.errors.refused }) };
export const Paused: Story = { render: step({ error: signin.phone.errors.paused }) };
export const WaitToTryAgain: Story = { render: step({ error: signin.phone.errors.wait(120) }) };
export const CouldNotSend: Story = { render: step({ error: signin.phone.errors.couldNotSend }) };
export const Offline: Story = { render: step({ error: signin.phone.errors.offline }) };
export const ServerError: Story = { render: step({ error: signin.phone.errors.server }) };
/** One copy: a sheet is a window of its own, over everything. */
export const Countries: Story = { render: () => <CountrySheet country="IN" onPick={noop} onClose={noop} /> };
