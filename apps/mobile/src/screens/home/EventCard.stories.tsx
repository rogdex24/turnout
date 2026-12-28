import type { Meta, StoryObj } from "@storybook/react-native";
import { eventFixture, TICKETS_BY_WHO } from "@/api/eventFixtures";
import { Matrix } from "@/ui/storybook/Matrix";
import { EventTile, FeaturedCard } from "./EventCard";

const meta: Meta = { title: "Screens/EventCard", component: EventTile };

export default meta;
type Story = StoryObj;

const noop = () => undefined;

export const Featured: Story = {
  render: () => (
    <Matrix padded>
      <FeaturedCard event={eventFixture()} onPress={noop} />
    </Matrix>
  ),
};

export const FeaturedFreeNoVenue: Story = {
  render: () => (
    <Matrix padded>
      <FeaturedCard
        event={eventFixture({
          is_free: true,
          price_min: null,
          price_max: null,
          venue: { name: null, area: "jubilee-hills", lat: null, lng: null },
        })}
        onPress={noop}
      />
    </Matrix>
  ),
};

export const FeaturedDateOnly: Story = {
  render: () => (
    <Matrix padded>
      <FeaturedCard event={eventFixture({ starts_at_local: "2026-11-07", price_max: null })} onPress={noop} />
    </Matrix>
  ),
};

export const FeaturedPricesDiffer: Story = {
  render: () => (
    <Matrix padded>
      <FeaturedCard event={eventFixture({ price_min: 3499, price_max: null, tickets: TICKETS_BY_WHO })} onPress={noop} />
    </Matrix>
  ),
};

export const TilePricesDiffer: Story = {
  render: () => (
    <Matrix padded>
      <EventTile event={eventFixture({ price_min: 3499, price_max: null, tickets: TICKETS_BY_WHO })} onPress={noop} />
    </Matrix>
  ),
};

export const Tile: Story = {
  render: () => (
    <Matrix padded>
      <EventTile event={eventFixture({ title: "Telugu Stand-up Night", category: "comedy" })} onPress={noop} />
    </Matrix>
  ),
};

export const FeaturedNear: Story = {
  render: () => (
    <Matrix padded>
      <FeaturedCard event={eventFixture()} distance="2.1 km" onPress={noop} />
    </Matrix>
  ),
};

export const TileNear: Story = {
  render: () => (
    <Matrix padded>
      <EventTile event={eventFixture({ title: "Telugu Stand-up Night", category: "comedy" })} distance="2.1 km" onPress={noop} />
    </Matrix>
  ),
};

export const TileLongTitle: Story = {
  render: () => (
    <Matrix padded>
      <EventTile
        event={eventFixture({ title: "An Evening of Carnatic Fusion with the Hyderabad Youth Orchestra", category: "music" })}
        onPress={noop}
      />
    </Matrix>
  ),
};
