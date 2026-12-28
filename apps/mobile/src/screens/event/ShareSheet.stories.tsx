import type { Meta, StoryObj } from "@storybook/react-native";
import type { ApiEvent } from "@turnout/contract/events";
import { View } from "react-native";
import { event as copy } from "@/copy/event";
import { eventFixture } from "@/model/eventFixture";
import { shareDrafts, type WrittenDraft } from "@/model/shareDrafts";
import { ShareSheet } from "./ShareSheet";

const meta: Meta = { title: "Screens/ShareSheet", component: ShareSheet };

export default meta;
type Story = StoryObj;

const NOW = Date.parse("2026-12-28T12:00:00+05:30");
const EVERYTHING: Partial<ApiEvent> = {
  starts_at_local: "2027-01-02T19:00:00+05:30",
  ends_at: "2027-01-02T22:00:00+05:30",
  venue: { name: "Phoenix Arena", area: "hitec-city", lat: 17.4472, lng: 78.4005 },
};
const NOTHING = { plan: "", ask: "" };

// A sheet is a platform Modal, so each story shows it open over the screen rather than a four cell matrix.
const sheet = (over: Partial<ApiEvent> | null, first?: WrittenDraft) => (): React.JSX.Element => {
  const event = eventFixture(over ?? {});
  return (
    <View className="flex-1 bg-bg">
      <ShareSheet
        drafts={(over && shareDrafts(event, event.url, NOW, copy.send)) ?? NOTHING}
        link={event.url}
        first={first}
        onSend={() => Promise.resolve(false)}
        onClose={() => undefined}
      />
    </View>
  );
};

export const Plan: Story = { render: sheet(EVERYTHING) };
export const Ask: Story = { render: sheet(EVERYTHING, "ask") };
/** Only the day, no host, no end and no exact point. */
export const FewFacts: Story = {
  render: sheet({
    starts_at_local: "2027-01-02",
    is_all_day: true,
    organiser: null,
    venue: { name: null, area: "jubilee-hills", lat: null, lng: null },
  }),
};
export const LongTitle: Story = {
  render: sheet({
    ...EVERYTHING,
    title: "The Monsoon Theory and Friends, an Open Air Evening of Songs, Stories and Slow Dancing under the Stars",
  }),
};
/** The person took every word out: Send is off and the line says what to do. */
export const Empty: Story = { render: sheet(null) };
