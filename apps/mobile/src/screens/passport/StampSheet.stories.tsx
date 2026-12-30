import type { Meta, StoryObj } from "@storybook/react-native";
import type { PassportStamp } from "@turnout/contract/app/reviews";
import { View } from "react-native";
import { passportFixture } from "@/model/passportFixtures";
import { StampSheet } from "./StampSheet";

const meta: Meta = { title: "Screens/StampSheet", component: StampSheet };

export default meta;
type Story = StoryObj;

const noop = () => undefined;
const [withHost, notListed] = passportFixture(2) as [PassportStamp, PassportStamp];
const story = (stamp: PassportStamp): Story => ({
  render: () => (
    <View className="flex-1 bg-bg">
      <StampSheet stamp={stamp} onOpenEvent={noop} onRemove={async () => "refused"} onClose={noop} />
    </View>
  ),
});

export const WithHost = story(withHost);
/** No page to open any more. */
export const NotListed = story(notListed);
