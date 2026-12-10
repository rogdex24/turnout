import type { Meta, StoryObj } from "@storybook/react-native";
import { EVENTS, eventFixture } from "@/api/eventFixtures";
import { dayGroups, listItems } from "@/model/eventList";
import { Matrix } from "@/ui/storybook/Matrix";
import { type HomeList, HomeView, type HomeViewProps } from "./HomeView";

const meta: Meta = { title: "Screens/Home", component: HomeView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
/** The list is built against a fixed clock, so the story reads the same every day. */
const NOW = Date.parse("2026-10-30T09:00:00+05:30");
const ready = (shows = EVENTS): HomeList => ({ status: "ready", items: listItems(dayGroups(shows, NOW)) });

const AREAS = [
  { slug: "hitec-city", label: "Hitec City" },
  { slug: "jubilee-hills", label: "Jubilee Hills" },
  { slug: "banjara-hills", label: "Banjara Hills" },
];

const base: HomeViewProps = {
  list: ready(),
  areas: AREAS,
  selectedArea: null,
  onSelectArea: noop,
  offline: false,
  refreshing: false,
  onRefresh: noop,
  onEndReached: noop,
  more: "idle",
  onRetryMore: noop,
  onRetry: noop,
  onOpenEvent: noop,
};

const framed = (props: Partial<HomeViewProps>) => () => (
  <Matrix framed>
    <HomeView {...base} {...props} />
  </Matrix>
);

export const Loading: Story = { render: framed({ list: { status: "loading" } }) };
export const Loaded: Story = { render: framed({}) };
export const LoadingMore: Story = { render: framed({ more: "loading" }) };
export const LoadMoreFailed: Story = { render: framed({ more: "failed" }) };
export const Refreshing: Story = { render: framed({ refreshing: true }) };
export const Empty: Story = { render: framed({ list: ready([]), areas: [] }) };
export const AreaFiltered: Story = {
  render: framed({
    selectedArea: "banjara-hills",
    list: ready(EVENTS.filter((show) => show.venue.area === "banjara-hills")),
  }),
};
export const EmptyArea: Story = { render: framed({ selectedArea: "jubilee-hills", list: ready([]) }) };
export const OneShow: Story = { render: framed({ list: ready([eventFixture()]) }) };
export const ErrorServer: Story = { render: framed({ list: { status: "error", kind: "server" } }) };
export const ErrorOffline: Story = { render: framed({ list: { status: "error", kind: "offline" }, offline: true }) };
export const Offline: Story = { render: framed({ offline: true }) };
