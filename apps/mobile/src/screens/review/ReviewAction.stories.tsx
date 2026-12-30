import type { Meta, StoryObj } from "@storybook/react-native";
import { useState } from "react";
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

/** Press "I went" and the stamp comes down. */
function Landing() {
  const [went, setWent] = useState(false);
  return (
    <ReviewActionView
      action={went ? "write" : "iWent"}
      onIWent={() => setWent(true)}
      onWrite={noop}
      passport={{
        event: { id: "ev-1", category: "community", starts_at_local: "2026-10-17T19:00:00+05:30", venue: { area: "jubilee-hills" } },
        onOpen: noop,
      }}
    />
  );
}

export const StampLands: Story = {
  render: () => (
    <View className="flex-1 justify-center bg-bg px-4">
      <Landing />
    </View>
  ),
};
