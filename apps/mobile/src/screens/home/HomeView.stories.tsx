import type { Meta, StoryObj } from "@storybook/react-native";
import { collectionFixture, editionFixture } from "@/api/editionFixtures";
import { BEFORE_BREAK_EVENTS, BREAK_NOW, EVENTS, eventFixture, FIXTURE_NOW } from "@/api/eventFixtures";
import { ANYTHING, type HomeFilters, openingFilters, THIS_WEEKEND, TRADE_TAG, upcoming, WEST } from "@/model/homeFilters";
import { Matrix } from "@/ui/storybook/Matrix";
import { FilterSheet, type FilterSheetProps } from "./FilterSheet";
import { type HomeList, HomeView, type HomeViewProps } from "./HomeView";

const meta: Meta = { title: "Screens/Home", component: HomeView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
/** The list is built against a fixed clock, so the story reads the same every day. */
const ready = (events = EVENTS): HomeList => ({ status: "ready", events: upcoming(events, FIXTURE_NOW) });

const base: HomeViewProps = {
  list: ready(),
  now: FIXTURE_NOW,
  filters: ANYTHING,
  opening: openingFilters(upcoming(EVENTS, FIXTURE_NOW), ANYTHING, FIXTURE_NOW),
  remembered: ANYTHING,
  fresh: ANYTHING,
  onChangeFilters: noop,
  onReset: noop,
  near: "idle",
  onFindNear: async () => null,
  onLeaveNear: () => undefined,
  offline: false,
  refreshing: false,
  onRefresh: noop,
  onRetry: noop,
  onOpenEvent: noop,
  onOpenPicks: noop,
  onOpenPlaces: noop,
  onSearch: noop,
};

const framed = (props: Partial<HomeViewProps>) => () => (
  <Matrix framed>
    <HomeView {...base} {...props} />
  </Matrix>
);
const filtered = (filters: Partial<HomeFilters>): Story => ({ render: framed({ filters: { ...ANYTHING, ...filters } }) });

export const Loading: Story = { render: framed({ list: { status: "loading" } }) };
export const Loaded: Story = { render: framed({}) };
export const Weekend: Story = {
  render: framed({ filters: THIS_WEEKEND, opening: { filters: THIS_WEEKEND, few: null } }),
};
export const Picks: Story = {
  render: framed({ filters: THIS_WEEKEND, opening: { filters: THIS_WEEKEND, few: null }, editions: [editionFixture()] }),
};
export const PicksAndCollection: Story = { render: framed({ editions: [editionFixture(), collectionFixture()] }) };
const onBreak = upcoming(BEFORE_BREAK_EVENTS, BREAK_NOW);
/** The card of a holiday break, 12 days before it, and the list a tap on it brings. */
export const HolidayBreak: Story = { render: framed({ list: { status: "ready", events: onBreak }, now: BREAK_NOW }) };
export const HolidayBreakChosen: Story = {
  render: framed({ list: { status: "ready", events: onBreak }, now: BREAK_NOW, filters: { ...ANYTHING, when: "sankranti-2027" } }),
};
/** The way to the places at the end of the prompts, and on its own where there are none. */
export const Places: Story = { render: framed({ places: true }) };
export const PlacesOnly: Story = { render: framed({ list: ready([]), places: true }) };
export const Refreshing: Story = { render: framed({ refreshing: true }) };
export const Filtered: Story = filtered({ when: "weekend", part: "evening", areas: WEST, kinds: ["music", "comedy"], price: "low" });
export const Areas: Story = filtered({ areas: ["banjara-hills", "jubilee-hills"] });
export const Near: Story = filtered({ near: { lat: 17.44, lng: 78.38, exact: true } });
export const Empty: Story = { render: framed({ list: ready([]) }) };
export const EmptyFiltered: Story = filtered({ when: "today", kinds: ["comedy"] });
export const EmptyNoWayOut: Story = filtered({ when: "tomorrow", kinds: ["kids"], price: "free" });
export const OneEvent: Story = { render: framed({ list: ready([eventFixture()]) }) };
const table = (id: string) => eventFixture({ id, title: `Table ${id} at the board game night` });
export const Folded: Story = {
  render: framed({ list: ready([table("1"), table("2"), table("3"), eventFixture({ id: "fair", tags: [TRADE_TAG] })]) }),
};
export const ErrorServer: Story = { render: framed({ list: { status: "error", kind: "server" } }) };
export const ErrorOffline: Story = { render: framed({ list: { status: "error", kind: "offline" }, offline: true }) };
export const Offline: Story = { render: framed({ offline: true }) };

const sheet = (props: Partial<FilterSheetProps>): Story => ({
  render: () => (
    <FilterSheet
      events={upcoming(EVENTS, FIXTURE_NOW)}
      now={FIXTURE_NOW}
      filters={ANYTHING}
      fresh={ANYTHING}
      near="idle"
      onFindNear={async () => null}
      onLeaveNear={() => undefined}
      onShow={noop}
      onClose={noop}
      {...props}
    />
  ),
});
export const Sheet = sheet({});
export const SheetHoliday = sheet({ events: onBreak, now: BREAK_NOW, filters: { ...ANYTHING, when: "sankranti-2027" } });
export const SheetChosen = sheet({
  filters: { ...ANYTHING, when: "weekend", part: "evening", areas: ["banjara-hills"], kinds: ["comedy"], price: "low" },
});
