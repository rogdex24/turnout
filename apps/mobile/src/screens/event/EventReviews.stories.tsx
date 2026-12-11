import type { Meta, StoryObj } from "@storybook/react-native";
import { eventReviewsFixture } from "@/model/reviewFixtures";
import { Matrix } from "@/ui/storybook/Matrix";
import { EventReviewsView } from "./EventReviews";

const meta: Meta = { title: "Screens/EventReviews", component: EventReviewsView };

export default meta;
type Story = StoryObj;

export const Three: Story = {
  render: () => (
    <Matrix padded>
      <EventReviewsView reviews={eventReviewsFixture()} />
    </Matrix>
  ),
};
export const None: Story = {
  render: () => (
    <Matrix padded>
      <EventReviewsView
        reviews={eventReviewsFixture({
          rollup: { count: 0, averageRating: null, newcomerFriendly: { yes: 0, somewhat: 0, no: 0 } },
          reviews: [],
        })}
      />
    </Matrix>
  ),
};
