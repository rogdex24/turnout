import type { Meta, StoryObj } from "@storybook/react-native";
import { Matrix } from "@/ui/storybook/Matrix";
import { type SavedState, SavedView } from "./SavedView";

const meta: Meta = { title: "Screens/Saved", component: SavedView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

const story = (state: SavedState): Story => ({
  render: () => (
    <Matrix framed>
      <SavedView
        state={state}
        onOpenEvent={noop}
        onOpenHost={noop}
        onRemove={noop}
        onUnfollowSeries={noop}
        onFindEvents={noop}
        onRetry={noop}
      />
    </Matrix>
  ),
});

export const Loaded = story({
  status: "ready",
  saves: [
    {
      eventId: "ev-1",
      title: "Quiz night at the lake",
      startsAt: "2026-12-12T13:30:00.000Z",
      isAllDay: false,
      savedAt: "2026-12-10T10:00:00.000Z",
      area: "kondapur",
      venueName: null,
    },
    {
      eventId: "ev-2",
      title: "Sunday pottery for beginners",
      startsAt: "2026-12-13T18:30:00.000Z",
      isAllDay: true,
      savedAt: "2026-12-09T10:00:00.000Z",
      venueName: "Clay Studio",
    },
  ],
  hosts: [{ kind: "organiser", id: "org-1", name: "Boardroom Club", followedAt: "2026-12-01T00:00:00.000Z" }],
  series: [{ kind: "series", id: "ser-1", name: "Saturday board games", followedAt: "2026-12-02T00:00:00.000Z" }],
});
/** One the operator called off, and one no site lists any more. */
export const NotListed = story({
  status: "ready",
  saves: [
    {
      eventId: "ev-1",
      title: "Quiz night at the lake",
      startsAt: "2026-12-12T13:30:00.000Z",
      isAllDay: false,
      savedAt: "2026-12-10T10:00:00.000Z",
      area: "kondapur",
      venueName: null,
      status: "called_off",
    },
    {
      eventId: "ev-2",
      title: "Sunday pottery for beginners",
      startsAt: "2026-12-13T18:30:00.000Z",
      isAllDay: true,
      savedAt: "2026-12-09T10:00:00.000Z",
      venueName: "Clay Studio",
      status: "delisted",
    },
  ],
  hosts: [],
  series: [],
});
export const Empty = story({ status: "ready", saves: [], hosts: [], series: [] });
export const Loading = story({ status: "loading" });
export const Failed = story({ status: "error", kind: "offline" });
