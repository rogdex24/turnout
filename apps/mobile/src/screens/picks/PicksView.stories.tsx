import type { Meta, StoryObj } from "@storybook/react-native";
import { collectionFixture, editionFixture } from "@/api/editionFixtures";
import { Matrix } from "@/ui/storybook/Matrix";
import { type PicksState, PicksView } from "./PicksView";

const meta: Meta = { title: "Screens/Picks", component: PicksView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
const story = (state: PicksState, offline = false): Story => ({
  render: () => (
    <Matrix framed>
      <PicksView state={state} offline={offline} onBack={noop} onOpenEvent={noop} onSeeEvents={noop} onShare={noop} onRetry={noop} />
    </Matrix>
  ),
});
const weekly = editionFixture();
const collection = collectionFixture();

export const Loaded = story({ status: "ready", edition: weekly, items: weekly.items });
export const SomeGone = story({ status: "ready", edition: weekly, items: weekly.items.slice(2) });
export const Collection = story({ status: "ready", edition: collection, items: collection.items });
export const Offline = story({ status: "ready", edition: weekly, items: weekly.items }, true);
export const Loading = story({ status: "loading" });
export const ErrorServer = story({ status: "error", kind: "server" });
export const Over = story({ status: "over" });
export const NotFound = story({ status: "not_found" });
