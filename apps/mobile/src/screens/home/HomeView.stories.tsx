import type { Meta, StoryObj } from "@storybook/react-native";
import { EVENTS, eventFixture } from "@/api/eventFixtures";
import { dayGroups, listItems } from "@/model/eventList";
import { DEFAULT_HOME_FILTERS } from "@/model/homeFilters";
import { Matrix } from "@/ui/storybook/Matrix";
import { type HomeList, HomeView, type HomeViewProps } from "./HomeView";

const meta: Meta = { title: "Screens/Home", component: HomeView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
/** The list is built against a fixed clock, so the story reads the same every day. */
const NOW = Date.parse("2026-10-30T09:00:00+05:30");
const ready = (events = EVENTS): HomeList => ({ status: "ready", items: listItems(dayGroups(events, NOW)) });

const AREAS = [
  { slug: "hitec-city", label: "Hitec City" },
  { slug: "jubilee-hills", label: "Jubilee Hills" },
  { slug: "banjara-hills", label: "Banjara Hills" },
];

const base: HomeViewProps = {
  list: ready(),
  areas: AREAS,
  filters: DEFAULT_HOME_FILTERS,
  onChangeFilters: noop,
  onClear: noop,
  onArea: noop,
  near: "idle",
  onNear: noop,
  offline: false,
  refreshing: false,
  onRefresh: noop,
  onEndReached: noop,
  more: "idle",
  onRetryMore: noop,
  onRetry: noop,
  onOpenEvent: noop,
  onSearch: noop,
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
    filters: { ...DEFAULT_HOME_FILTERS, area: "banjara-hills" },
    list: ready(EVENTS.filter((event) => event.venue.area === "banjara-hills")),
  }),
};
export const EmptyArea: Story = { render: framed({ filters: { ...DEFAULT_HOME_FILTERS, area: "jubilee-hills" }, list: ready([]) }) };
const NEAR = { ...DEFAULT_HOME_FILTERS, near: { lat: 17.44, lng: 78.38, exact: true } };
export const Near: Story = { render: framed({ filters: NEAR }) };
export const NearEmpty: Story = { render: framed({ filters: NEAR, list: ready([]) }) };
export const NearFinding: Story = { render: framed({ near: "finding" }) };
export const NearLocationOff: Story = { render: framed({ near: "off" }) };
export const NearNotFound: Story = { render: framed({ near: "not_found" }) };
export const SoloWeekend: Story = {
  render: framed({
    filters: { ...DEFAULT_HOME_FILTERS, window: "weekend", solo: true },
    list: ready(EVENTS.filter((event) => event.tags.includes("audience:solo-friendly"))),
  }),
};
export const EmptyWeekend: Story = { render: framed({ filters: { ...DEFAULT_HOME_FILTERS, window: "weekend" }, list: ready([]) }) };
export const OneEvent: Story = { render: framed({ list: ready([eventFixture()]) }) };
export const ErrorServer: Story = { render: framed({ list: { status: "error", kind: "server" } }) };
export const ErrorOffline: Story = { render: framed({ list: { status: "error", kind: "offline" }, offline: true }) };
export const Offline: Story = { render: framed({ offline: true }) };
