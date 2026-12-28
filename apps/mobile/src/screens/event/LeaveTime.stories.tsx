import type { Meta, StoryObj } from "@storybook/react-native";
import { settings } from "@/copy/settings";
import { Matrix } from "@/ui/storybook/Matrix";
import { LeaveTimeView, type LeaveTimeViewProps } from "./LeaveTime";

const meta: Meta = { title: "Screens/LeaveTime", component: LeaveTimeView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
const at = (local: string) => Date.parse(`${local}:00+05:30`);
const START = at("2026-10-30T20:00");

const shows = (over: Partial<LeaveTimeViewProps>) => () => (
  <Matrix padded>
    <LeaveTimeView
      card={{ kind: "ask", was: null }}
      start={START}
      now={at("2026-10-29T10:00")}
      onSet={noop}
      onRemove={noop}
      onCalendar={noop}
      {...over}
    />
  </Matrix>
);

const set = { kind: "set", at: at("2026-10-30T19:15") } as const;

export const Asking: Story = { render: shows({}) };
/** Starts at 12:15 AM, so people leave the evening before. */
export const AfterMidnight: Story = { render: shows({ start: at("2026-10-31T00:15") }) };
/** Half past seven has gone by, so only one time is left and both buttons are off. */
export const LastChance: Story = { render: shows({ now: at("2026-10-30T19:35") }) };
export const TimeSet: Story = { render: shows({ card: set }) };
export const NoPermission: Story = {
  render: shows({ card: set, silent: { title: settings.notifications.openSettings, onPress: noop } }),
};
/** Android, which may hold a reminder back. */
export const MayBeLate: Story = { render: shows({ card: set, late: true }) };
export const StartChanged: Story = { render: shows({ card: { kind: "ask", was: at("2026-10-30T18:30") } }) };
export const NoCalendar: Story = { render: shows({ card: set, calendarFailed: true }) };
