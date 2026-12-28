import type { Meta, StoryObj } from "@storybook/react-native";
import { EVENTS } from "@/api/eventFixtures";
import { placeDetailFixture, placeFixture } from "@/api/placeFixtures";
import { Matrix } from "@/ui/storybook/Matrix";
import { type PlaceState, PlaceView } from "./PlaceView";

const meta: Meta = { title: "Screens/Place", component: PlaceView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
const story = (state: PlaceState): Story => ({
  render: () => (
    <Matrix framed>
      <PlaceView
        state={state}
        onBack={noop}
        onRetry={noop}
        onSeePlaces={noop}
        onShare={noop}
        onDirections={noop}
        onOpenLink={noop}
        onOpenEvent={noop}
      />
    </Matrix>
  ),
});

/** Everything a place can have. */
export const Full = story({
  status: "ready",
  place: placeDetailFixture({
    heads_up: "The made-up gate asks for covered shoulders, and phones stay at the door.",
    official_url: "https://example.com/seed-lake-path",
    point_source: "osm",
    nearby: EVENTS.slice(0, 3),
  }),
});
/** The least: no metro station near, no official page, nothing on. */
export const Plain = story({ status: "ready", place: placeDetailFixture({ lat: 17.25, lng: 78.2 }) });
export const Listed = story({ status: "listed", place: placeFixture(), read: { status: "loading" } });
export const ListedOffline = story({ status: "listed", place: placeFixture(), read: { status: "error", kind: "offline" } });
export const Loading = story({ status: "loading" });
export const ErrorServer = story({ status: "error", kind: "server" });
export const NotFound = story({ status: "not_found" });
