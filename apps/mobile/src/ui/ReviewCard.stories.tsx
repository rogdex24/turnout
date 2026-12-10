import type { Meta, StoryObj } from "@storybook/react-native";
import { View } from "react-native";
import { eventReviewsFixture } from "@/model/reviewFixtures";
import { ReviewCard } from "./ReviewCard";
import { Matrix } from "./storybook/Matrix";

const meta: Meta = { title: "UI/ReviewCard", component: ReviewCard };

export default meta;
type Story = StoryObj;

/** A plain review, one with a host reply, and one with no name and no words. */
export const Variants: Story = {
  render: () => (
    <Matrix padded>
      <View className="gap-3 py-2">
        {eventReviewsFixture().reviews.map((item) => (
          <ReviewCard key={item.id} review={item} />
        ))}
      </View>
    </Matrix>
  ),
};
