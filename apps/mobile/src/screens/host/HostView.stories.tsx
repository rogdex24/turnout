import type { Meta, StoryObj } from "@storybook/react-native";
import { EVENTS } from "@/api/eventFixtures";
import { hostFixture } from "@/api/hostFixtures";
import { Matrix } from "@/ui/storybook/Matrix";
import { type HostDates, type HostState, HostView } from "./HostView";

const meta: Meta = { title: "Screens/Host", component: HostView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

const story = (state: HostState, dates: HostDates, following = false): Story => ({
  render: () => (
    <Matrix framed>
      <HostView
        state={state}
        dates={dates}
        following={following}
        onToggleFollow={noop}
        onOpenEvent={noop}
        onOpenLink={noop}
        onShare={noop}
        onBack={noop}
        onRetry={noop}
        onSeeEvents={noop}
      />
    </Matrix>
  ),
});

export const Loaded = story({ status: "ready", host: hostFixture() }, { status: "ready", events: EVENTS.slice(0, 3) });
export const Following = story({ status: "ready", host: hostFixture() }, { status: "ready", events: EVENTS.slice(0, 1) }, true);
/** The host has said what the evening is like. */
export const WhatItsLike = story(
  {
    status: "ready",
    host: hostFixture({ newcomer: { ...hostFixture().newcomer, food: "veg_available", alcohol: "served", taking_part: "everyone_joins" } }),
  },
  { status: "ready", events: EVENTS.slice(0, 1) },
);
export const NoDates = story(
  {
    status: "ready",
    host: hostFixture({
      instagram: null,
      website: null,
      series: [],
      newcomer: { note: null, skill_level: null, what_to_bring: null, typical_size: null, languages: [] },
      rating: { count: 0, averageRating: null, newcomerFriendly: { yes: 0, somewhat: 0, no: 0 } },
    }),
  },
  { status: "ready", events: [] },
);
export const Loading = story({ status: "loading" }, { status: "loading" });
export const NotFound = story({ status: "not_found", followed: null }, { status: "loading" });
export const NotFoundFollowed = story({ status: "not_found", followed: "Boardroom Club" }, { status: "loading" });
