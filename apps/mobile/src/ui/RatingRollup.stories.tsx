import type { Meta, StoryObj } from "@storybook/react-native";
import { RatingRollup } from "./RatingRollup";
import { Matrix } from "./storybook/Matrix";

const meta: Meta = { title: "UI/RatingRollup", component: RatingRollup };

export default meta;
type Story = StoryObj;

export const Rated: Story = {
  render: () => (
    <Matrix padded>
      <RatingRollup rollup={{ count: 38, averageRating: 4.6, newcomerFriendly: { yes: 30, somewhat: 6, no: 2 } }} />
    </Matrix>
  ),
};

export const OneReview: Story = {
  render: () => (
    <Matrix padded>
      <RatingRollup rollup={{ count: 1, averageRating: 3, newcomerFriendly: { yes: 0, somewhat: 1, no: 0 } }} />
    </Matrix>
  ),
};

export const NoReviews: Story = {
  render: () => (
    <Matrix padded>
      <RatingRollup rollup={{ count: 0, averageRating: null, newcomerFriendly: { yes: 0, somewhat: 0, no: 0 } }} />
    </Matrix>
  ),
};
