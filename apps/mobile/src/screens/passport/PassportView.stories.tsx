import type { Meta, StoryObj } from "@storybook/react-native";
import { passportFixture } from "@/model/passportFixtures";
import { Matrix } from "@/ui/storybook/Matrix";
import { type PassportState, PassportView } from "./PassportView";

const meta: Meta = { title: "Screens/Passport", component: PassportView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
/** Each in both themes, at the default and the largest text size. */
const story = (state: PassportState, offline = false): Story => ({
  render: () => (
    <Matrix framed>
      <PassportView state={state} offline={offline} onBack={noop} onOpenStamp={noop} onSeeEvents={noop} onRetry={noop} />
    </Matrix>
  ),
});
const ready = (count: number): PassportState => ({ status: "ready", stamps: passportFixture(count) });

export const None = story(ready(0));
export const One = story(ready(1));
export const Two = story(ready(2));
export const Three = story(ready(3));
export const Twelve = story(ready(12));
export const Offline = story(ready(2), true);
export const Loading = story({ status: "loading" });
export const ErrorServer = story({ status: "error", kind: "server" });
