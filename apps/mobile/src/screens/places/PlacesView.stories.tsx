import type { Meta, StoryObj } from "@storybook/react-native";
import { PLACES } from "@/api/placeFixtures";
import { kmTo } from "@/model/distance";
import { Matrix } from "@/ui/storybook/Matrix";
import { type PlacesState, PlacesView, type PlacesViewProps } from "./PlacesView";

const meta: Meta = { title: "Screens/Places", component: PlacesView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
const story = (state: PlacesState, over: Partial<PlacesViewProps> = {}): Story => ({
  render: () => (
    <Matrix framed>
      <PlacesView state={state} distance={() => null} onBack={noop} onOpenPlace={noop} onSeeEvents={noop} onRetry={noop} {...over} />
    </Matrix>
  ),
});
const ready: PlacesState = { status: "ready", places: PLACES };

export const Loaded = story(ready);
export const Near = story(ready, { distance: (place) => kmTo({ lat: 17.39, lng: 78.37 }, place) });
export const Offline = story(ready, { offline: true });
export const Loading = story({ status: "loading" });
export const ErrorServer = story({ status: "error", kind: "server" });
export const Empty = story({ status: "ready", places: [] });
