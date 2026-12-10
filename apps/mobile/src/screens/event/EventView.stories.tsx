import type { Meta, StoryObj } from "@storybook/react-native";
import { eventFixture } from "@/api/eventFixtures";
import { Matrix } from "@/ui/storybook/Matrix";
import { EventView, type EventViewProps } from "./EventView";

const meta: Meta = { title: "Screens/Show", component: EventView };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

const base: EventViewProps = {
  detail: { status: "ready", show: eventFixture() },
  onBack: noop,
  onRetry: noop,
  onSeeEvents: noop,
  onOpenLink: noop,
  onBuy: noop,
};

const ready = (show = eventFixture(), over: Partial<EventViewProps> = {}) => framed({ detail: { status: "ready", show }, ...over });

const framed = (props: Partial<EventViewProps>) => () => (
  <Matrix framed>
    <EventView {...base} {...props} />
  </Matrix>
);

export const Loading: Story = { render: framed({ detail: { status: "loading" } }) };
export const Ready: Story = { render: ready() };
export const LongTitle: Story = {
  render: ready(eventFixture({ title: "An Evening of Ghazals and Stories from the Old City of Hyderabad", category: "theatre" })),
};
export const FreeNoVenue: Story = {
  render: ready(
    eventFixture({
      is_free: true,
      price_min: null,
      price_max: null,
      category: "comedy",
      venue: { name: null, area: "jubilee-hills", lat: null, lng: null },
    }),
  ),
};
export const DateOnlyNoTicket: Story = {
  render: ready(eventFixture({ starts_at_local: "2026-11-07", ticket_url: "", price_max: null })),
};
export const NotFound: Story = { render: framed({ detail: { status: "not_found" } }) };
export const ErrorServer: Story = { render: framed({ detail: { status: "error", kind: "server" } }) };
export const ErrorOffline: Story = { render: framed({ detail: { status: "error", kind: "offline" } }) };
