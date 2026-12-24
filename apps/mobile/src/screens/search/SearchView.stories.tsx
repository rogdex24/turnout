import type { Meta, StoryObj } from "@storybook/react-native";
import { EVENTS } from "@/api/eventFixtures";
import { Matrix } from "@/ui/storybook/Matrix";
import { type SearchState, SearchView } from "./SearchView";

const meta: Meta = { title: "Screens/Search", component: SearchView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

const story = (value: string, state: SearchState): Story => ({
  render: () => (
    <Matrix framed>
      <SearchView
        value={value}
        onChangeText={noop}
        onSubmit={noop}
        state={state}
        onOpened={noop}
        onOpenEvent={noop}
        onRetry={noop}
        onBack={noop}
      />
    </Matrix>
  ),
});

export const Start = story("", { status: "idle" });
export const Loading = story("comedy", { status: "loading" });
export const Results = story("comedy", { status: "ready", text: "comedy", events: EVENTS.slice(2, 5), total: 3, closest: false });
export const MoreThanFit = story("comedy", { status: "ready", text: "comedy", events: EVENTS, total: 56, closest: false });
export const Closest = story("standp", { status: "ready", text: "standp", events: EVENTS.slice(2, 4), total: 2, closest: true });
export const Nothing = story("falconry", { status: "ready", text: "falconry", events: [], total: 0, closest: true });
export const LongText = story("board games night for beginners near Jubilee Hills this weekend", {
  status: "ready",
  text: "board games night for beginners near Jubilee Hills this weekend",
  events: EVENTS.slice(0, 1),
  total: 1,
  closest: false,
});
export const ErrorServer = story("comedy", { status: "error", kind: "server" });
export const ErrorOffline = story("comedy", { status: "error", kind: "offline" });
